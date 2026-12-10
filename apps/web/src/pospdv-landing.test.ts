import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { listPrimaryLandingProducts, loadCanonicalCatalog } from '../catalog-contract.mjs';
const page = new URL('../public/sistemas/pospdv/index.html', import.meta.url);
describe('POSPDV hand-authored commercial landing', () => {
  it('links the three distinct PDVs and preserves original static HTML', async () => {
    for (const slug of ['pdv-artisys','pdv-nexus','pospdv']) expect(listPrimaryLandingProducts().find(p => p.slug === slug)?.href).toBe('https://artisys.dev/sistemas/'+slug+'/');
    const html = readFileSync(page,'utf8');
    const { generateCatalogPages } = await import('../scripts/generate-product-pages.mjs');
    generateCatalogPages();
    expect(readFileSync(page,'utf8')).toBe(html);
  });
  it('references real local media and clearly offers software only', () => {
    const html = readFileSync(page,'utf8');
    for (const name of ['caixa','mesas','cozinha','produtos','financeiro']) {
      expect(html).toContain('/sistemas/pospdv/media/'+name+'.webp');
      expect(readFileSync(new URL('media/'+name+'.webp',page)).subarray(8,12).toString()).toBe('WEBP');
    }
    expect(html).toContain('não acompanham');
    expect(html.match(/data-product-cta/g)).toHaveLength(2);
  });
  it('provides useful, consistent and indexable FAQ content in both static HTML and catalog', () => {
    const html = readFileSync(page,'utf8');
    const faq = html.match(/<section class="section light" id="duvidas"[\s\S]*?<\/section>/)?.[0] || '';
    const product = loadCanonicalCatalog().products.find(p => p.slug === 'pospdv');
    expect(product.faq).toHaveLength(14);
    expect(faq.match(/<details>/g)).toHaveLength(14);
    const escapeHtml = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    for (const {question, answer} of product.faq) {
      expect(faq).toContain('<summary>'+escapeHtml(question)+'</summary><p>'+escapeHtml(answer)+'</p>');
    }
    expect(faq).toContain('funciona sem internet');
    expect(faq).toContain('NFC-e');
    expect(faq).toContain('não acompanham');
    expect(faq).toContain('backup');
    expect(faq).not.toMatch(/FAQPage|<script/i);
  });
});
