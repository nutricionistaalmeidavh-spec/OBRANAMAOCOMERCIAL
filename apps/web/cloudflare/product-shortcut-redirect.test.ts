import { describe, expect, it } from 'vitest';
import { handleProductShortcutRedirect } from './product-shortcut-redirect';

describe('product shortcut redirect', () => {
  it.each(['/obranamao', '/obranamao/', '/ObraNaMao', '/obra-na-mao'])('301 %s to the Obra na Mão page', (path) => {
    const response = handleProductShortcutRedirect(new Request('https://artisys.dev' + path + '?utm_source=tiktok'));
    expect(response?.status).toBe(301);
    expect(response?.headers.get('location')).toBe('https://artisys.dev/sistemas/obra-na-mao/?utm_source=tiktok');
  });
  it.each(['/comercial', '/comercial/', '/sistemas/pdv-nexus', '/sistemas/pdv-nexus/', '/sistemas/negocios', '/sistemas/negocios/'])('301 %s to the catalog, keeping the query', (path) => {
    const response = handleProductShortcutRedirect(new Request('https://artisys.dev' + path + '?cupom=X'));
    expect(response?.status).toBe(301);
    expect(response?.headers.get('location')).toBe('https://artisys.dev/outros-sistemas/?cupom=X');
  });
  it.each(['/sistemas/nutridesk', '/sistemas/nutridesk/'])('301 %s to the NutriWay page', (path) => {
    const response = handleProductShortcutRedirect(new Request('https://artisys.dev' + path + '?utm_source=tiktok'));
    expect(response?.status).toBe(301);
    expect(response?.headers.get('location')).toBe('https://artisys.dev/sistemas/nutriway/?utm_source=tiktok');
  });
  it.each(['/agente-vendas', '/agente-vendas/', '/wppprospector', '/wppprospector/', '/wppprospector/index.html'])('301 %s to the Agente Vendas page', (path) => {
    const response = handleProductShortcutRedirect(new Request('https://artisys.dev' + path + '?utm_source=tiktok'));
    expect(response?.status).toBe(301);
    expect(response?.headers.get('location')).toBe('https://artisys.dev/sistemas/agente-vendas/?utm_source=tiktok');
  });
  it.each(['/sistemas', '/sistemas/', '/links/', '/links/index.html'])('301 %s to the home page', (path) => {
    const response = handleProductShortcutRedirect(new Request('https://artisys.dev' + path + '?utm_source=tiktok'));
    expect(response?.status).toBe(301);
    expect(response?.headers.get('location')).toBe('https://artisys.dev/?utm_source=tiktok');
  });
  it('ignores other paths and non-GET', () => {
    expect(handleProductShortcutRedirect(new Request('https://artisys.dev/sistemas/agro/'))).toBeNull();
    expect(handleProductShortcutRedirect(new Request('https://artisys.dev/obranamao', { method: 'POST' }))).toBeNull();
  });
});
