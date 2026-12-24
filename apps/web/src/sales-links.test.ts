import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import ctas from '../public/sistemas/whatsapp-ctas.json';
import { validWhatsappEvent } from '../cloudflare/whatsapp-attribution';
// @ts-expect-error módulo de build em JS puro
import { generateCatalogPages } from '../scripts/generate-product-pages.mjs';
// @ts-expect-error módulo de build em JS puro
import { COMPRA_PELO_WHATSAPP } from '../scripts/landings/compra.mjs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const listed = ['pdv-artisys', 'artisys-finance', 'nutridesk'];
// Sem anúncio confirmado: a venda vai direto para o WhatsApp, não para a loja.
const whatsappOnly = ['pdv-nexus', 'obra-na-mao'];

describe('Páginas de produto: compra e dúvida em todas', () => {
  beforeAll(() => { generateCatalogPages(); });

  it.each([...listed, ...whatsappOnly])('%s oferece os canais certos no topo e no final', (slug) => {
    const page = read(`../public/sistemas/${slug}/index.html`);
    expect(page.match(/href="https:\/\/(?:www|produto)\.mercadolivre\.com\.br\//g) ?? []).toHaveLength(listed.includes(slug) ? 2 : 0);
    for (const cta of ['duvida-topo', 'duvida-final']) {
      expect(page).toContain(`data-wa-cta="${cta}" href="https://wa.me/5516982338805?text=`);
      expect(validWhatsappEvent(slug, cta)).toBe(true);
    }
    const channel = listed.includes(slug) ? 'mercadolivre.com.br' : 'wa.me/';
    expect(page.indexOf('data-product-cta')).toBeLessThan(page.indexOf(channel));
  });

  it.each(['pdv-artisys', 'pdv-nexus', 'obra-na-mao', 'artisys-finance'])('%s vende pelo WhatsApp enquanto o checkout está pausado', (slug) => {
    const page = read(`../public/sistemas/${slug}/index.html`);
    expect(COMPRA_PELO_WHATSAPP).toBe(true);
    expect(page).not.toMatch(/<a [^>]*href="[^"]*comprar\?oferta=/);
    for (const cta of ['comprar-topo', 'comprar-final']) {
      expect(page).toContain(`data-wa-cta="${cta}"`);
      expect(validWhatsappEvent(slug, cta)).toBe(true);
    }
    expect(page.match(/>Comprar pelo WhatsApp<\/a>/g)).toHaveLength(2);
  });

  it('a coleção Negócios também não leva ao checkout pausado', () => {
    expect(read('../public/sistemas/negocios/index.html')).not.toContain('comprar?oferta=');
  });

  it.each(['../public/oficina', '../public/wppprospector', '../public/gestãoholerites'])('%s mantém os dois canais', (dir) => {
    const page = read(`${dir}/index.html`);
    expect(page).toContain('mercadolivre.com.br');
    expect(page).toContain('wa.me/5516982338805');
  });

  it('conta os cliques de WhatsApp do POSPDV', () => {
    expect(read('../public/sistemas/pospdv/index.html')).not.toContain('mercadolivre.com.br');
    for (const cta of ['licenca-topo', 'licenca-final']) {
      expect(read('../public/sistemas/pospdv/index.html')).toContain(`data-wa-cta="${cta}"`);
      expect(validWhatsappEvent('pospdv', cta)).toBe(true);
    }
  });

  it('mantém a lista de botões do navegador igual à do servidor', () => {
    const tracker = read('../public/sistemas/whatsapp-attribution.js');
    const client = JSON.parse(/const ctas=(\{.*?\});/.exec(tracker)![1]);
    const { advocacia: _own, ...shared } = ctas;
    expect(client).toEqual(shared);
  });

  it('a Central conta Vitrine e Kit no navegador e no servidor', () => {
    for (const id of ['vitrine-artisys', 'kit-artisys']) {
      expect(read('../public/links/links-analytics.js')).toContain(`'${id}'`);
      expect(read('../cloudflare/links-analytics.ts')).toContain(`'${id}'`);
    }
  });
});
