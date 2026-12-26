import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const paginas = [
  '../index.html', '../public/links/index.html', '../public/links/diagnostico/index.html', '../public/oficina/index.html',
  '../public/gestãoholerites/index.html', '../public/sistemas/pospdv/index.html',
  // As páginas de produto e de coleção saem destes dois modelos.
  '../scripts/generate-product-pages.mjs', '../scripts/landings/obra-na-mao.mjs',
];

describe('movimento das páginas públicas', () => {
  it.each(paginas)('%s carrega o mesmo movimento, antes da primeira pintura', pagina => {
    const cabecas = read(pagina).split('</head>').slice(0, -1);
    expect(cabecas.length).toBeGreaterThan(0);
    for (const cabeca of cabecas) {
      expect(cabeca).toContain('href="/movimento.css"');
      expect(cabeca).toContain('<script src="/movimento.js"></script>');
    }
  });

  it('respeita quem desativa animações e não esconde nada sem JavaScript', () => {
    const css = read('../public/movimento.css'), js = read('../public/movimento.js');
    expect(js).toContain('prefers-reduced-motion: reduce');
    expect(css.indexOf('.mv-abre')).toBeGreaterThan(css.indexOf('@media (prefers-reduced-motion:no-preference)'));
    // Fora dos quadros de animação, nenhuma regra deixa conteúdo invisível.
    expect(css.replace(/@keyframes[^}]+\}[^}]*\}+/g, '')).not.toMatch(/opacity:0|visibility:hidden/);
  });

  it('mostra no HTML o valor final do gráfico, do prato e da DRE', () => {
    const obra = read('../scripts/landings/obra-na-mao.mjs');
    for (const valor of ['R$ 91.000', 'R$ 52.000', 'R$ 39.000']) expect(obra).toContain(`>${valor}</dd>`);
    const produtos = read('../scripts/generate-product-pages.mjs');
    expect(produtos).toContain('<dd>363 kcal</dd>');
    expect(produtos).toContain('<b>R$ 1.301</b>');
    const agente = read('../scripts/landings/agente-vendas.mjs');
    expect(agente).toContain('<b data-ate="950">950</b>');
    expect(agente).toContain('data-ate="5">5</dd>');
  });
});
