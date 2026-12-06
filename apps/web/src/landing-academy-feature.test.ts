import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const landing = read('../index.html');
const entry = read('./artisys-landing.ts');
const styles = read('./artisys-academy-feature.css');
const seo = read('../seo.config.mjs');

describe('ArtiSys homepage — Academy and systems without retired DevKitTools', () => {
  it('links to the actual Academy application from the header, featured card and footer', () => {
    const nav = landing.split('id="nav-links"')[1]?.split('</div></nav>')[0] ?? '';
    expect(nav.indexOf('href="/academy"')).toBeGreaterThan(-1);
    expect(nav.indexOf('href="/academy"')).toBeLessThan(nav.indexOf('href="/sistemas/"'));
    // Sem turma aberta, a Academy saiu do topo do hero (12/2026) para os sistemas virem primeiro.
    expect(landing).not.toContain('class="academy-hero-pill"');
    expect(landing).toContain('class="academy-feature-link" href="/academy"');
    // Academy oculta por enquanto (12/2026): links e seção ficam no HTML com hidden, prontos para reabrir.
    expect(landing).toContain('<a href="/academy" hidden>ArtiSys Academy</a>');
    expect(landing).toContain('<a class="nav-academy" href="/academy" hidden>');
    expect(landing).toContain('<section class="academy-feature container" id="academy" hidden');
    expect(read('./artisys-home-section-polish.css')).toContain('.academy-feature[hidden],.header .nav-academy[hidden],.footer-links a[hidden]{display:none!important}');
    expect(landing).not.toContain('href="https://artisys.dev/" class="academy-feature-link"');
  });

  it('keeps the hero focused on systems while the Academy teaser styles stay available', () => {
    const hero = landing.split('<section class="hero container viral-hero"')[1]?.split('</section>')[0] ?? '';
    expect(hero).not.toContain('academy-hero-pill');
    expect(styles).toContain('display:grid;grid-template-columns:40px minmax(0,1fr) 28px;');
    expect(styles).toContain('grid-template-columns:38px minmax(0,1fr) 28px;');
    expect(styles).not.toContain('flex-basis:100%');
    expect(styles).not.toContain('.academy-hero-pill-dot');
    expect(styles).toContain('.hero.viral-hero .hero-actions .button{min-height:70px;');
  });

  it('displays a complete Academy showcase after systems and proof without duplicating existing courses', () => {
    const first = landing.indexOf('<section class="academy-feature container" id="academy"');
    const products = landing.indexOf('<section class="product-highlights container" id="produtos"');
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeGreaterThan(products);
    expect(first).toBeGreaterThan(landing.indexOf('id="prova"'));
    expect(landing.match(/<section class="academy-feature container"/g)).toHaveLength(1);

    const card = landing.slice(first, landing.indexOf('</section>', first));
    expect(card).toContain('aria-labelledby="academy-feature-title"');
    expect(card).toContain('Última turma encerrada · entre na lista de espera');
    const titles = [...card.matchAll(/class="academy-feature-course-details"><strong>([^<]+)<\/strong>/g)]
      .map(match => match[1]);
    expect(titles).toEqual([
      'Automação de Canal com IA',
      'Desenvolvimento de Sistemas com IA',
      'Engenharia Reversa com IA',
    ]);
    expect(card.match(/class="academy-feature-course" href="\/academy"/g)).toHaveLength(3);
  });

  it('preserves production systems and access to Obra na Mão', () => {
    expect(landing).toContain('class="nav-login" href="./sistema.html#portal"');
    expect(landing).not.toContain('id="devkits"');
    expect(landing).not.toContain('href="/devkits/"');
    expect(landing).toContain('href="/sistemas/"');
    expect(landing).toContain('href="/sistemas/obra-na-mao/"');
    expect(landing).toContain('id="prova"');
    expect(landing).toContain('MH Hidráulica LTDA');
  });

  it('uses a responsive, accessible marketing-only Academy visual without paid services', () => {
    expect(entry).toContain("import './artisys-academy-feature.css';");
    for (const token of ['.academy-feature{', '.academy-feature-course{', '@media(max-width:950px)', '@media(max-width:600px)', '@media(prefers-reduced-motion:reduce)', ':focus-visible']) {
      expect(styles).toContain(token);
    }
    expect(styles).not.toMatch(/(\/api\/|stripe|oauth|checkout|\.app-shell)/i);
    // Academy oculta (12/2026): título e descrição da home falam só dos sistemas.
    expect(seo).toContain("title: 'ArtiSys | Sistemas prontos e sob medida para empresas'");
    expect(seo).not.toContain('Conheça a ArtiSys Academy e os sistemas');
  });
});
