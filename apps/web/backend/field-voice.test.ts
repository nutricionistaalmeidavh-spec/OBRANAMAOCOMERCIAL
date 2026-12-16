import { describe, expect, it, vi } from 'vitest';
import { allowVoiceCall, handleFieldVoice, MAX_AUDIO_BYTES, sanitizeDraft, STRUCTURE_MODEL, structureFieldDictation, TRANSCRIBE_MODEL, transcribeFieldAudio, VOICE_CALLS_PER_HOUR, VoiceError } from './field-voice';

const audio = Buffer.alloc(4000, 7).toString('base64');
const db = () => { const counts = new Map<string, number>(); return { prepare: () => ({ bind: (key: string, bucket: number) => ({ first: async <T,>() => { const k = key + bucket; counts.set(k, (counts.get(k) || 0) + 1); return { count: counts.get(k) } as T; } }) }) }; };

describe('transcrição de voz do campo', () => {
  it('transcreve em português com o Whisper e devolve só o texto', async () => {
    const ai = { run: vi.fn(async () => ({ text: '  Choveu de manhã,   equipe parada até as nove. ' })) };
    expect(await transcribeFieldAudio(ai, { data: audio, mimeType: 'audio/webm;codecs=opus' })).toBe('Choveu de manhã, equipe parada até as nove.');
    const [model, input] = ai.run.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(model).toBe(TRANSCRIBE_MODEL);
    expect(input).toMatchObject({ audio, language: 'pt', task: 'transcribe' });
  });
  it('recusa formato, tamanho e ausência do binding com mensagens para o encarregado', async () => {
    const ai = { run: vi.fn() };
    await expect(transcribeFieldAudio(ai, { data: audio, mimeType: 'video/mp4' })).rejects.toThrow('Formato');
    await expect(transcribeFieldAudio(ai, { data: 'AAAA', mimeType: 'audio/webm' })).rejects.toThrow('curta');
    await expect(transcribeFieldAudio(ai, { data: Buffer.alloc(MAX_AUDIO_BYTES + 10).toString('base64'), mimeType: 'audio/mp4' })).rejects.toThrow('longa');
    await expect(transcribeFieldAudio(undefined, { data: audio, mimeType: 'audio/webm' })).rejects.toMatchObject({ status: 503 });
    expect(ai.run).not.toHaveBeenCalled();
  });
  it('avisa quando não houve fala reconhecível', async () => {
    await expect(transcribeFieldAudio({ run: async () => ({ text: '' }) }, { data: audio, mimeType: 'audio/mp4' })).rejects.toMatchObject({ status: 422 });
  });
});

describe('ditar o dia', () => {
  it('separa nota, ocorrências e pendências com JSON mode', async () => {
    const ai = { run: vi.fn(async () => ({ response: { note: 'Dia de prumadas no térreo.', occurrences: [{ text: 'Chuva até 9h' }], issues: [{ title: 'Falta tubo 50mm', description: 'Pedir ao almoxarifado' }] } })) };
    const draft = await structureFieldDictation(ai, 'texto');
    expect(draft.issues[0].title).toBe('Falta tubo 50mm');
    const [model, input] = ai.run.mock.calls[0] as unknown as [string, Record<string, any>];
    expect(model).toBe(STRUCTURE_MODEL);expect(input.response_format.type).toBe('json_schema');
  });
  it('nunca perde o relato: falha ou resposta vazia vira a nota inteira', async () => {
    expect(await structureFieldDictation({ run: async () => { throw new Error("JSON Mode couldn't be met"); } }, 'relato original')).toEqual({ note: 'relato original', occurrences: [], issues: [] });
    expect(sanitizeDraft('não é json', 'relato')).toEqual({ note: 'relato', occurrences: [], issues: [] });
    expect(sanitizeDraft({ note: '', occurrences: [{ text: ' ' }], issues: [{ title: '', description: 'x' }] }, 'relato').note).toBe('relato');
  });
  it('limita tamanhos e quantidades do que volta do modelo', () => {
    const draft = sanitizeDraft(JSON.stringify({ note: 'n', occurrences: Array.from({ length: 30 }, (_, i) => ({ text: 'o' + i })), issues: [{ title: 'x'.repeat(200), description: 'd' }] }), 't');
    expect(draft.occurrences).toHaveLength(10);expect(draft.issues[0].title).toHaveLength(80);
  });
});

describe('uso e limites', () => {
  it('modo texto só transcreve; modo dia também separa', async () => {
    const ai = { run: vi.fn(async (model: string) => model === TRANSCRIBE_MODEL ? { text: 'faltou cimento' } : { response: { note: '', occurrences: [], issues: [{ title: 'Faltou cimento', description: '' }] } }) };
    expect(await handleFieldVoice({ AI: ai, DB: db() }, 'u1', { data: audio, mimeType: 'audio/webm' })).toEqual({ transcript: 'faltou cimento' });
    expect((await handleFieldVoice({ AI: ai, DB: db() }, 'u1', { data: audio, mimeType: 'audio/webm', mode: 'day' })).draft?.issues).toHaveLength(1);
  });
  it('limita chamadas por pessoa por hora', async () => {
    const store = db();
    for (let i = 0; i < VOICE_CALLS_PER_HOUR; i++) expect(await allowVoiceCall(store, 'u', 0)).toBe(true);
    expect(await allowVoiceCall(store, 'u', 0)).toBe(false);
    expect(await allowVoiceCall(store, 'u', 3_600_000)).toBe(true);
    await expect(handleFieldVoice({ AI: { run: vi.fn() }, DB: { prepare: () => ({ bind: () => ({ first: async <T,>() => ({ count: 999 }) as T }) }) } }, 'u', { data: audio, mimeType: 'audio/webm' })).rejects.toBeInstanceOf(VoiceError);
  });
});
