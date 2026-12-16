import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appendText, blobToBase64, DICTATION_TARGETS, MAX_RECORDING_MS, pickMimeType } from './field-voice-ui';

describe('voz no campo — interface', () => {
  it('escolhe opus no Android e mp4 no iPhone', () => {
    expect(pickMimeType(t => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickMimeType(t => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMimeType(() => false)).toBe('');
  });
  it('acrescenta o texto ditado sem apagar o que já estava escrito', () => {
    expect(appendText('', 'Choveu')).toBe('Choveu');
    expect(appendText('Equipe completa', 'choveu à tarde')).toBe('Equipe completa. choveu à tarde');
    expect(appendText('Equipe completa.', 'Choveu')).toBe('Equipe completa. Choveu');
    expect(appendText('Nota', '   ')).toBe('Nota');
  });
  it('converte o áudio para base64 sem estourar a pilha em gravações longas', async () => {
    const bytes = new Uint8Array(200_000).map((_, i) => i % 251);
    const b64 = await blobToBase64(new Blob([bytes]));
    expect(Buffer.from(b64, 'base64').equals(Buffer.from(bytes))).toBe(true);
  });
  it('dita nos campos de texto do dia, da pendência e do apontamento, com limite de 3 minutos', () => {
    expect(DICTATION_TARGETS).toEqual(['#dayNote', '#ireason', '#snote']);
    expect(MAX_RECORDING_MS).toBe(180_000);
  });
  it('liga a voz só para quem edita o dia e passa pela rota certa em cada modo', () => {
    const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
    expect(main).toContain("api.post('/api/phone/field/voice/transcribe'");
    expect(main).toContain("api.post('/api/field/voice/transcribe'");
    expect(main).toMatch(/initFieldVoice\(\{[\s\S]*fieldAccess\(role as FieldRole,b\.membership\?\.permissions\)\.canEdit\)/);
  });
  it('field.js só aplica o que foi revisado e não mexe em RDO fechado', () => {
    const field = readFileSync(new URL('../public/field.js', import.meta.url), 'utf8');
    expect(field).toContain('window.fieldVoiceBridge=');
    expect(field).toContain("O RDO deste dia já foi fechado. Reabra o RDO para incluir o que foi ditado.");
    expect(field).toContain("source:'voz'");
  });
});
