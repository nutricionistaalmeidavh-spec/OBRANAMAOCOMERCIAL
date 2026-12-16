import { registerFieldLifecycle } from './field-lifecycle-client';

/**
 * Voz no campo (Obra360).
 * P0: microfone ao lado dos campos de texto (nota do dia, descrição da pendência, observação do apontamento).
 * P1: "Ditar o dia" — uma gravação vira nota, ocorrências e pendências em rascunho, revisados antes de salvar.
 * Sem internet, a gravação fica guardada no aparelho e é transcrita quando o sinal volta.
 */
export type VoiceDraft = { note: string; occurrences: { text: string }[]; issues: { title: string; description: string }[] };
export type VoiceDeps = {
  transcribe: (body: { data: string; mimeType: string; mode: 'text' | 'day'; context?: string }) => Promise<{ transcript: string; draft?: VoiceDraft }>;
  notify: (message: string) => void;
};
type Bridge = {
  date(): string;
  canEdit(): boolean;
  applyDay(input: { note: string; occurrences: { text: string }[] }): Promise<{ note: boolean; occurrences: number }>;
  openIssueDraft(input: { title: string; description: string }): void;
};
declare global { interface Window { fieldVoiceBridge?: Bridge } }

export const MAX_RECORDING_MS = 3 * 60 * 1000;
/** Campos que ganham microfone: o texto entra no campo e a pessoa salva pelo botão de sempre. */
export const DICTATION_TARGETS = ['#dayNote', '#ireason', '#snote'] as const;

export function pickMimeType(isSupported: (type: string) => boolean) {
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) if (isSupported(type)) return type;
  return '';
}
export function appendText(current: string, addition: string) {
  const a = current.trim(), b = addition.trim();
  return !a ? b : !b ? a : `${a}${/[.!?]$/.test(a) ? ' ' : '. '}${b}`;
}
export async function blobToBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// ---------- fila offline (IndexedDB) ----------
type Queued = { id: string; data: string; mimeType: string; date: string; createdAt: string };
const DB_NAME = 'obra-voice', STORE = 'pending';
function openQueue(): Promise<IDBDatabase> {
  return new Promise((ok, no) => { const r = indexedDB.open(DB_NAME, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}
async function queueOp<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openQueue();
  return new Promise((ok, no) => { const r = fn(db.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
}
export const voiceQueue = {
  add: (item: Queued) => queueOp('readwrite', s => s.put(item)),
  all: () => queueOp<Queued[]>('readonly', s => s.getAll() as IDBRequest<Queued[]>),
  remove: (id: string) => queueOp('readwrite', s => s.delete(id)),
};

// ---------- gravação ----------
type Recording = { stop(): Promise<{ data: string; mimeType: string } | null>; cancel(): void };
async function startRecording(onTick: (ms: number) => void, onLimit: () => void): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Este navegador não grava áudio. Atualize o navegador ou use o Chrome/Safari.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mimeType = pickMimeType(t => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [], started = Date.now();
  let cancelled = false;
  const tick = setInterval(() => { const ms = Date.now() - started; onTick(ms); if (ms >= MAX_RECORDING_MS && recorder.state === 'recording') onLimit(); }, 250);
  const done = new Promise<void>(ok => { recorder.onstop = () => ok(); });
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.start(1000);
  const release = () => { clearInterval(tick); stream.getTracks().forEach(t => t.stop()); };
  return {
    async stop() { if (recorder.state === 'recording') recorder.stop(); await done; release(); if (cancelled || !chunks.length) return null; const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }); return { data: await blobToBase64(blob), mimeType: (blob.type || 'audio/webm') }; },
    cancel() { cancelled = true; if (recorder.state === 'recording') recorder.stop(); release(); },
  };
}

function recorderBar(title: string) {
  document.getElementById('voiceRecorder')?.remove();
  const bar = document.createElement('div');
  bar.id = 'voiceRecorder'; bar.className = 'voice-recorder'; bar.setAttribute('role', 'status');
  bar.innerHTML = `<span class="voice-dot" aria-hidden="true"></span><span class="voice-label">${esc(title)} · <b id="voiceTime">0:00</b></span><button type="button" id="voiceCancel" class="voice-secondary">Cancelar</button><button type="button" id="voiceStop">Concluir</button>`;
  document.body.append(bar);
  return bar;
}
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Grava; devolve o áudio ou null se cancelado. Uma gravação por vez. */
let busy = false;
async function record(title: string, deps: VoiceDeps) {
  if (busy) return null; busy = true;
  try {
    let finish: () => void = () => {};
    const rec = await startRecording(ms => { const t = document.getElementById('voiceTime'); if (t) t.textContent = fmt(ms); }, () => finish());
    const bar = recorderBar(title);
    return await new Promise<{ data: string; mimeType: string } | null>(resolve => {
      let settled = false;
      // Concluir pelo botão ou pelo limite de 3 minutos segue para a transcrição.
      finish = async () => { if (settled) return; settled = true; bar.querySelector('.voice-label')!.textContent = 'Preparando o áudio…'; const audio = await rec.stop(); bar.remove(); resolve(audio); };
      bar.querySelector('#voiceCancel')!.addEventListener('click', () => { if (settled) return; settled = true; rec.cancel(); bar.remove(); resolve(null); });
      bar.querySelector('#voiceStop')!.addEventListener('click', () => void finish());
    });
  } catch (e) {
    const name = (e as { name?: string }).name;
    deps.notify(name === 'NotAllowedError' ? 'Permita o uso do microfone para ditar.' : (e as Error).message || 'Não foi possível gravar.');
    return null;
  } finally { busy = false; }
}

async function keepForLater(audio: { data: string; mimeType: string }, deps: VoiceDeps) {
  await voiceQueue.add({ id: crypto.randomUUID(), ...audio, date: window.fieldVoiceBridge?.date() || '', createdAt: new Date().toISOString() });
  deps.notify('Sem internet: o áudio ficou guardado no aparelho e será transcrito quando o sinal voltar.');
}

// ---------- P0: microfone nos campos ----------
async function dictateInto(field: HTMLTextAreaElement | HTMLInputElement, deps: VoiceDeps) {
  const audio = await record('Gravando', deps);
  if (!audio) return;
  if (!navigator.onLine) return keepForLater(audio, deps);
  const button = field.parentElement?.querySelector<HTMLButtonElement>('.voice-mic');
  button?.classList.add('busy');
  try {
    const { transcript } = await deps.transcribe({ ...audio, mode: 'text' });
    field.value = appendText(field.value, transcript);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
    deps.notify('Texto ditado inserido. Confira e salve.');
  } catch (e) {
    if (!navigator.onLine) return keepForLater(audio, deps);
    deps.notify((e as Error).message || 'Não foi possível transcrever.');
  } finally { button?.classList.remove('busy'); }
}

function attachMicButtons(deps: VoiceDeps) {
  for (const selector of DICTATION_TARGETS) {
    const field = document.querySelector<HTMLTextAreaElement | HTMLInputElement>(selector);
    if (!field || field.disabled || field.dataset.voice === 'on') continue;
    field.dataset.voice = 'on';
    const wrap = document.createElement('div'); wrap.className = 'voice-field';
    field.replaceWith(wrap); wrap.append(field);
    const mic = document.createElement('button');
    mic.type = 'button'; mic.className = 'voice-mic'; mic.setAttribute('aria-label', 'Ditar por voz'); mic.title = 'Ditar por voz';
    mic.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z"/></svg>';
    mic.addEventListener('click', () => void dictateInto(field, deps));
    wrap.append(mic);
  }
}

// ---------- P1: ditar o dia ----------
function reviewSheet(draft: VoiceDraft, transcript: string, deps: VoiceDeps) {
  document.getElementById('voiceReview')?.remove();
  const dialog = document.createElement('dialog');
  dialog.id = 'voiceReview'; dialog.className = 'voice-review';
  const occ = draft.occurrences.map((o, i) => `<label class="voice-item"><input type="checkbox" data-occ="${i}" checked><textarea data-occ-text="${i}" rows="2">${esc(o.text)}</textarea></label>`).join('');
  const iss = draft.issues.map((x, i) => `<div class="voice-item voice-issue"><div><strong>${esc(x.title)}</strong>${x.description ? `<p>${esc(x.description)}</p>` : ''}</div><button type="button" class="voice-secondary" data-issue="${i}">Registrar</button></div>`).join('');
  dialog.innerHTML = `<div class="sheet"><div class="sheet-head"><div><h2>Revisar o que foi ditado</h2><div class="meta">Nada foi salvo ainda. Ajuste o texto e escolha o que entra no dia.</div></div><button class="close" type="button" aria-label="Fechar">×</button></div>
  <div class="card"><strong>Nota do dia</strong><textarea id="voiceNote" rows="4">${esc(draft.note)}</textarea></div>
  <div class="card"><strong>Ocorrências</strong>${occ || '<p class="meta">Nenhuma ocorrência identificada.</p>'}</div>
  <div class="card"><strong>Pendências sugeridas</strong><p class="meta">Cada pendência abre o formulário de sempre para escolher pavimento e etapa.</p>${iss || '<p class="meta">Nenhuma pendência identificada.</p>'}</div>
  <details class="card"><summary>Ver transcrição completa</summary><p class="meta">${esc(transcript)}</p></details>
  <button id="voiceApply" class="btn" type="button">Incluir nota e ocorrências no dia</button></div>`;
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('.close')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelectorAll<HTMLButtonElement>('[data-issue]').forEach(button => button.addEventListener('click', () => {
    const issue = draft.issues[Number(button.dataset.issue)];
    button.disabled = true; button.textContent = 'Aberta';
    dialog.close();
    window.fieldVoiceBridge?.openIssueDraft(issue);
  }));
  dialog.querySelector('#voiceApply')!.addEventListener('click', async () => {
    const bridge = window.fieldVoiceBridge; if (!bridge) return;
    const note = (dialog.querySelector('#voiceNote') as HTMLTextAreaElement).value;
    const occurrences = draft.occurrences.map((_, i) => ({ checked: (dialog.querySelector(`[data-occ="${i}"]`) as HTMLInputElement).checked, text: (dialog.querySelector(`[data-occ-text="${i}"]`) as HTMLTextAreaElement).value })).filter(o => o.checked).map(o => ({ text: o.text }));
    const button = dialog.querySelector('#voiceApply') as HTMLButtonElement; button.disabled = true;
    try { const r = await bridge.applyDay({ note, occurrences }); dialog.close(); deps.notify(`Incluído no dia: ${r.note ? 'nota' : ''}${r.note && r.occurrences ? ' e ' : ''}${r.occurrences ? `${r.occurrences} ocorrência(s)` : ''}${!r.note && !r.occurrences ? 'nada' : ''}.`); }
    catch (e) { button.disabled = false; deps.notify((e as Error).message || 'Não foi possível incluir.'); }
  });
}

async function transcribeDay(audio: { data: string; mimeType: string }, deps: VoiceDeps) {
  const { transcript, draft } = await deps.transcribe({ ...audio, mode: 'day' });
  reviewSheet(draft || { note: transcript, occurrences: [], issues: [] }, transcript, deps);
}

async function dictateDay(deps: VoiceDeps) {
  const bridge = window.fieldVoiceBridge;
  if (bridge && !bridge.canEdit()) return deps.notify('O RDO deste dia já foi fechado. Reabra o RDO para ditar.');
  const audio = await record('Conte como foi o dia', deps);
  if (!audio) return;
  if (!navigator.onLine) return keepForLater(audio, deps);
  const button = document.getElementById('voiceDayBtn') as HTMLButtonElement | null;
  if (button) { button.disabled = true; button.textContent = 'Transcrevendo…'; }
  try { await transcribeDay(audio, deps); }
  catch (e) { if (!navigator.onLine) await keepForLater(audio, deps); else deps.notify((e as Error).message || 'Não foi possível transcrever.'); }
  finally { if (button) { button.disabled = false; button.textContent = 'Ditar o dia'; } }
}

function attachDayButton(deps: VoiceDeps) {
  const note = document.getElementById('dayNote');
  if (!note || document.getElementById('voiceDayBtn')) return;
  const host = note.closest('.section, .card') || note.parentElement;
  if (!host) return;
  const button = document.createElement('button');
  button.type = 'button'; button.id = 'voiceDayBtn'; button.className = 'btn voice-day';
  button.textContent = 'Ditar o dia';
  button.title = 'Grave como foi o dia: o app separa nota, ocorrências e pendências para você revisar.';
  button.addEventListener('click', () => void dictateDay(deps));
  host.prepend(button);
}

// ---------- fila: transcreve o que ficou guardado ----------
let draining = false;
export async function drainVoiceQueue(deps: VoiceDeps) {
  if (draining || !navigator.onLine) return; draining = true;
  try {
    for (const item of await voiceQueue.all().catch(() => [] as Queued[])) {
      try { await transcribeDay(item, deps); await voiceQueue.remove(item.id); }
      catch { break; } // tenta de novo no próximo sinal
      // Uma revisão por vez: a próxima abre quando esta fechar.
      await new Promise<void>(ok => { const d = document.getElementById('voiceReview'); if (!d) return ok(); d.addEventListener('close', () => ok(), { once: true }); });
    }
  } finally { draining = false; }
}

let unsubscribe: (() => void) | undefined, currentDeps: VoiceDeps | undefined, onlineHooked = false;
export function initFieldVoice(deps: VoiceDeps, enabled: boolean) {
  unsubscribe?.(); unsubscribe = undefined; currentDeps = enabled ? deps : undefined;
  if (!enabled) return;
  const attach = () => { attachMicButtons(deps); attachDayButton(deps); };
  unsubscribe = registerFieldLifecycle({ screen: attach, sheet: attach });
  attach();
  if (!onlineHooked) { onlineHooked = true; window.addEventListener('online', () => { if (currentDeps) void drainVoiceQueue(currentDeps); }); }
  void drainVoiceQueue(deps);
}
