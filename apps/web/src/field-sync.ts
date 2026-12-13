/** Durable, identity-scoped drafts. Whole-project snapshots stop on overlapping remote divergence. */
export type Draft = { base: unknown; state: unknown; savedAt: string };
export function syncScope(b: any): string | null {
  const ids = [b?.user?.userId || b?.membership?.email, b?.membership?.companyId || b?.company?.id, b?.membership?.projectId || b?.project?.id];
  return ids.every(Boolean) ? `artisys:field-draft:${ids.map(encodeURIComponent).join(':')}` : null;
}
export function createFieldSync(options: { key: string; storage: Storage; baseline: unknown; readRemote: (known?: unknown) => Promise<unknown>; send: (state: any, remote?: unknown) => Promise<unknown>; status: (value: 'saving' | 'pending' | 'conflict' | 'idle') => void }) {
  let base = options.baseline, running: Promise<void> | null = null, disposed = false;
  // Paths that diverged in the last failed merge, e.g. ['days','2026-12-13','note'].
  let conflictPaths: string[][] = [], preferMine = false;
  const read = (): Draft | null => {
    const raw = options.storage.getItem(options.key);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object' || !('base' in draft) || !('state' in draft)) throw new Error('Rascunho local inválido; preservado para recuperação.');
    return draft;
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const plainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
  type MergeResult = { ok: true; value: unknown } | { ok: false };
  const mergeThreeWay = (baseline: unknown, remote: unknown, draft: unknown, path: string[] = [], conflicts: string[][] = [], mine = false): MergeResult => {
    if (same(draft, baseline)) return { ok: true, value: remote };
    if (same(remote, baseline) || same(remote, draft)) return { ok: true, value: draft };
    if (!plainObject(baseline) || !plainObject(remote) || !plainObject(draft)) {
      // An explicit user choice resolves only the diverged leaf; everything else still merges.
      if (mine) return { ok: true, value: draft };
      conflicts.push(path); return { ok: false };
    }
    const merged: Record<string, unknown> = {};
    let ok = true;
    const keys = new Set([...Object.keys(baseline), ...Object.keys(remote), ...Object.keys(draft)]);
    for (const key of keys) {
      const next = key === '_remote' ? { ok: true as const, value: remote[key] } : mergeThreeWay(baseline[key], remote[key], draft[key], [...path, key], conflicts, mine);
      if (!next.ok) { ok = false; continue; }
      if (next.value !== undefined) merged[key] = next.value;
    }
    return ok ? { ok: true, value: merged } : { ok: false };
  };
  const save = (state: unknown) => {
    if (disposed) throw new Error('Sessão encerrada. Entre novamente antes de salvar.');
    const existing = read();
    options.storage.setItem(options.key, JSON.stringify({ base: existing?.base ?? base, state, savedAt: new Date().toISOString() }));
    options.status('pending');
  };
  const flush = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    if (running) return running;
    running = (async () => {
      while (!disposed) {
        const draft = read(); if (!draft) return;
        options.status('saving');
        try {
          const remote = await options.readRemote(base);
          if (disposed) return;
          const found: string[][] = [];
          const merged = mergeThreeWay(draft.base, remote, draft.state, [], found, preferMine);
          if (!merged.ok) { conflictPaths = found; options.status('conflict'); return; }
          preferMine = false; conflictPaths = [];
          // The transport CAS revision belongs exclusively to the server.
          // The early fast-path of mergeThreeWay (remote===baseline) may return
          // the draft directly, therefore normalize _remote even on that path.
          const next = plainObject(merged.value) && plainObject(remote) && '_remote' in remote
            ? { ...merged.value, _remote: remote._remote } : merged.value;
          if (!same(remote, next)) await options.send(next, remote);
          if (disposed) return;
          base = same(remote, next) ? remote : await options.readRemote();
          if (disposed) return;
          const latest = read();
          if (latest && !same(latest, draft)) {
            const rebased = mergeThreeWay(draft.state, base, latest.state);
            options.storage.setItem(options.key, JSON.stringify(rebased.ok ? { ...latest, base, state: rebased.value } : latest));
            continue;
          }
          options.storage.removeItem(options.key); options.status('idle'); return;
        } catch { options.status('pending'); return; }
      }
    })().finally(() => { running = null; });
    return running;
  };
  /** The user keeps this device's version only where the two versions diverged. */
  const keepMine = () => { preferMine = true; return flush(); };
  /** The user discards this device's draft and adopts the version already online. */
  const useRemote = async () => {
    const remote = await options.readRemote();
    if (disposed) return;
    base = remote; conflictPaths = []; preferMine = false;
    options.storage.removeItem(options.key); options.status('idle');
    return remote;
  };
  return { read, save, flush, keepMine, useRemote, conflicts: () => conflictPaths.map(path => [...path]), dispose: () => { disposed = true; } };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const DAY_PARTS: Record<string, string> = {
  note: 'Nota do dia', plans: 'Planejamento', sessions: 'Apontamentos', assignments: 'Etapas do dia',
  materials: 'Materiais do RDO', photos: 'Fotos do RDO', events: 'Ocorrências', attendance: 'Presença'
};
const PROJECT_PARTS: Record<string, string> = {
  issues: 'Pendências', floors: 'Pavimentos e checklists', employees: 'Equipe', settings: 'Configurações',
  history: 'Histórico da obra', checklistTemplates: 'Modelos de checklist', project: 'Dados da obra'
};
/** Plain-language names of what diverged, for the person in the field (at most three). */
export function describeConflicts(paths: string[][]): string[] {
  const names = paths.map(([root, date, part]) => {
    if (root === 'days' && date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const label = DAY_PARTS[part || ''] || (String(part || '').startsWith('rdo') || String(part || '').endsWith('Reviewed') ? 'Fechamento do RDO' : 'Registro do dia');
      return `${label} de ${date.slice(8, 10)}/${date.slice(5, 7)}`;
    }
    return PROJECT_PARTS[root] || 'Dados da obra';
  });
  return Array.from(new Set(names)).slice(0, 3);
}

/**
 * Only what differs from the online version: changed days, changed floors (by number)
 * and changed top-level parts, plus the base revision for the server's compare-and-set.
 */
export function partialSnapshot(remote: unknown, next: unknown): Record<string, unknown> {
  const r = (remote && typeof remote === 'object' ? remote : {}) as Record<string, any>;
  const n = (next && typeof next === 'object' ? next : {}) as Record<string, any>;
  const out: Record<string, unknown> = { _remote: n._remote };
  for (const key of Object.keys(n)) {
    if (key === '_remote' || key === 'days' || key === 'floors') continue;
    if (!same(r[key], n[key])) out[key] = n[key];
  }
  const days: Record<string, unknown> = {};
  for (const [date, day] of Object.entries((n.days || {}) as Record<string, unknown>)) if (!same(r.days?.[date], day)) days[date] = day;
  if (Object.keys(days).length) out.days = days;
  if (Array.isArray(n.floors)) {
    const before = new Map((Array.isArray(r.floors) ? r.floors : []).map((floor: any) => [Number(floor?.number), floor]));
    const floors = n.floors.filter((floor: any) => !same(before.get(Number(floor?.number)), floor));
    if (floors.length) out.floors = floors;
  }
  return out;
}
