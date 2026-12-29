import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error módulo de build em JS puro
import { generateCatalogPages } from '../scripts/generate-product-pages.mjs';
// @ts-expect-error módulo de build em JS puro
import { PAGINAS } from '../scripts/landings/conteudo-obras-textos.mjs';
import { validWhatsappEvent } from '../cloudflare/whatsapp-attribution';

const read = (path: string) => readFileSync(new URL(`../public${path}`, import.meta.url), 'utf8');
const slugs: string[] = PAGINAS.map((p: { slug: string }) => p.slug);
const paginas = ['/obras/', ...slugs.map((s) => `/obras/${s}/`)];

describe('guia de obras', () => {
  beforeAll(() => { generateCatalogPages(); });

  it.each(paginas)('%s tem um título, endereço próprio, está no sitemap e leva ao Obra na Mão', (path) => {
    const html = read(`${path}index.html`);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="https://artisys.dev${path}">`);
    expect(html).toContain('href="/sistemas/obra-na-mao/"');
    expect(read('/sitemap.xml')).toContain(`<loc>https://artisys.dev${path}</loc>`);
    expect(html).not.toMatch(/undefined|\[object/);
  });

  it('não tem link interno quebrado nem âncora sem destino', () => {
    for (const path of paginas) {
      const html = read(`${path}index.html`);
      for (const [, href] of html.matchAll(/href="(\/obras[^"#]*)"/g)) {
        const arquivo = href.endsWith('/') ? `${href}index.html` : href;
        expect(existsSync(new URL(`../public${arquivo}`, import.meta.url)), `${path} -> ${href}`).toBe(true);
      }
      for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(html, `${path}#${id}`).toContain(`id="${id}"`);
    }
  });

  it('toda página do guia recebe link de pelo menos outra página dentro do texto ou do índice', () => {
    for (const slug of slugs) expect(read('/obras/index.html')).toContain(`href="/obras/${slug}/"`);
  });
});

describe('PDV com rastreio da equipe', () => {
  it('tem página própria, sem preço, com os dois botões de WhatsApp contados', () => {
    const html = read('/sistemas/pdv-frota-rastreio/index.html');
    expect(html).not.toContain('R$');
    for (const cta of ['duvida-topo', 'duvida-final']) {
      expect(html).toContain(`data-wa-cta="${cta}"`);
      expect(validWhatsappEvent('pdv-frota-rastreio', cta)).toBe(true);
    }
    for (const [, src] of html.matchAll(/src="(\/images\/home\/[^"]+)"/g)) expect(existsSync(new URL(`../public${src}`, import.meta.url)), src).toBe(true);
  });
});
