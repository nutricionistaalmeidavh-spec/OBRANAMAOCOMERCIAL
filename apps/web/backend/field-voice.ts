/**
 * Voz no campo: o encarregado grava, o Worker transcreve (Whisper no Workers AI)
 * e, no modo "ditar o dia", separa o texto em nota, ocorrências e pendências.
 * Nada é gravado na obra aqui: o celular recebe um rascunho para revisar.
 * O áudio não é guardado; só passa pela transcrição.
 */
export const TRANSCRIBE_MODEL = '@cf/openai/whisper-large-v3-turbo';
export const STRUCTURE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
/** ~4 MiB decodificados: alguns minutos de voz em opus/aac, o suficiente para o relato do dia. */
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
/** Chamadas por pessoa por hora: protege a cota diária gratuita de um uso em loop. */
export const VOICE_CALLS_PER_HOUR = 40;

export type AiBinding = { run(model: string, input: unknown): Promise<unknown> };
export type VoiceDraft = { note: string; occurrences: { text: string }[]; issues: { title: string; description: string }[] };
export class VoiceError extends Error { constructor(message: string, readonly status = 400) { super(message); this.name = 'VoiceError'; } }

const ALLOWED_TYPES = /^audio\/(webm|ogg|mp4|mpeg|mp3|aac|x-m4a|m4a|wav|x-wav)(;.*)?$/i;
const clean = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function decodedSize(base64: string) {
  const body = base64.replace(/\s/g, '');
  return Math.floor(body.length * 3 / 4) - (body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0);
}

export async function transcribeFieldAudio(ai: AiBinding | undefined, input: { data: unknown; mimeType: unknown; context?: string }) {
  if (!ai) throw new VoiceError('A transcrição por voz ainda não está ativada neste servidor.', 503);
  const mimeType = String(input.mimeType || '');
  const data = String(input.data || '').replace(/^data:[^,]*,/, '');
  if (!ALLOWED_TYPES.test(mimeType)) throw new VoiceError('Formato de áudio não suportado.');
  if (!data || !/^[A-Za-z0-9+/=\s]+$/.test(data)) throw new VoiceError('Áudio inválido.');
  const size = decodedSize(data);
  if (size < 512) throw new VoiceError('A gravação ficou curta demais. Segure e fale de novo.');
  if (size > MAX_AUDIO_BYTES) throw new VoiceError('Gravação longa demais. Divida em partes de até 3 minutos.');
  const result = await ai.run(TRANSCRIBE_MODEL, {
    audio: data.replace(/\s/g, ''), task: 'transcribe', language: 'pt', vad_filter: true,
    // Vocabulário de obra ajuda a acertar termos técnicos falados no canteiro.
    initial_prompt: `Relato de obra de construção civil em português do Brasil. ${clean(input.context, 400)}`.trim(),
  }) as { text?: unknown };
  const text = clean(result?.text, 4000);
  if (!text) throw new VoiceError('Não deu para entender o áudio. Tente falar mais perto do celular.', 422);
  return text;
}

const DRAFT_SCHEMA = {
  type: 'object',
  properties: {
    note: { type: 'string' },
    occurrences: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    issues: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string' } }, required: ['title', 'description'] } },
  },
  required: ['note', 'occurrences', 'issues'],
};

const SYSTEM = [
  'Você organiza o relato falado de um encarregado de obra de construção civil.',
  'Separe o texto em: note (resumo geral do dia, clima, andamento), occurrences (fatos pontuais do dia: chuva, falta, acidente, entrega, visita, atraso) e issues (problemas que precisam de ação depois: defeito, material faltando, bloqueio).',
  'Use só o que foi dito. Não invente números, nomes, pavimentos nem prazos. Escreva em português claro, frases curtas.',
  'Se algo não se encaixar, deixe em note. Listas podem ficar vazias. Título de pendência com no máximo 8 palavras.',
].join(' ');

export function sanitizeDraft(raw: unknown, transcript: string): VoiceDraft {
  let value = raw;
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { value = null; } }
  const record = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const list = (v: unknown) => Array.isArray(v) ? v : [];
  const occurrences = list(record.occurrences).map(o => ({ text: clean((o as Record<string, unknown>)?.text, 300) })).filter(o => o.text).slice(0, 10);
  const issues = list(record.issues).map(i => ({ title: clean((i as Record<string, unknown>)?.title, 80), description: clean((i as Record<string, unknown>)?.description, 500) })).filter(i => i.title).slice(0, 10);
  const note = clean(record.note, 2000);
  // Se o modelo não devolveu nada utilizável, o texto falado vira a nota: nada se perde.
  return note || occurrences.length || issues.length ? { note, occurrences, issues } : { note: transcript, occurrences: [], issues: [] };
}

export async function structureFieldDictation(ai: AiBinding | undefined, transcript: string): Promise<VoiceDraft> {
  if (!ai) throw new VoiceError('A transcrição por voz ainda não está ativada neste servidor.', 503);
  try {
    const result = await ai.run(STRUCTURE_MODEL, {
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: transcript }],
      response_format: { type: 'json_schema', json_schema: DRAFT_SCHEMA },
      max_tokens: 1200, temperature: 0.1,
    }) as { response?: unknown };
    return sanitizeDraft(result?.response, transcript);
  } catch {
    // "JSON Mode couldn't be met" ou indisponibilidade: o relato inteiro vira a nota para revisão.
    return { note: transcript, occurrences: [], issues: [] };
  }
}

type RateDb = { prepare(sql: string): { bind(...values: unknown[]): { first<T>(): Promise<T | null> } } };
export async function allowVoiceCall(db: RateDb, subject: string, now = Date.now()) {
  const bucket = Math.floor(now / 3_600_000);
  const row = await db.prepare(`INSERT INTO api_rate_limits(key,bucket,count,updated_at) VALUES(?,?,1,?)
    ON CONFLICT(key,bucket) DO UPDATE SET count=count+1,updated_at=excluded.updated_at RETURNING count`)
    .bind(`field-voice:${subject}`, bucket, new Date(now).toISOString()).first<{ count: number }>();
  return (row?.count ?? VOICE_CALLS_PER_HOUR + 1) <= VOICE_CALLS_PER_HOUR;
}

export async function handleFieldVoice(env: { AI?: AiBinding; DB: RateDb }, subject: string, body: Record<string, unknown>) {
  if (!(await allowVoiceCall(env.DB, subject))) throw new VoiceError('Muitas gravações em pouco tempo. Aguarde alguns minutos.', 429);
  const transcript = await transcribeFieldAudio(env.AI, { data: body.data, mimeType: body.mimeType, context: String(body.context || '') });
  if (body.mode !== 'day') return { transcript };
  return { transcript, draft: await structureFieldDictation(env.AI, transcript) };
}
