import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { listPrimaryLandingProducts } from '../catalog-contract.mjs';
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
});
