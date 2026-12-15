import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Central ArtiSys /links — navegação pública independente', () => {
  const html = read('../public/links/index.html');
  const css = read('../public/links/links.css');

  it('entrega documento próprio com identidade, SEO e acessibilidade', () => {
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain('rel="canonical" href="https://artisys.dev/links/"');
    expect(html).toContain('property="og:url" content="https://artisys.dev/links/"');
    expect(html).toContain('name="description"');
    expect(html).toContain('href="/artisys-logo.svg"');
    expect(html).toContain('class="skip-link" href="#conteudo"');
    expect(html).toMatch(/<main[^>]*id="conteudo"/);
    expect(html).toContain('aria-label="Redes e canais ArtiSys"');
    expect(html).not.toContain('href="#"');
  });

  it('leva aos destinos canônicos existentes e mantém os canais de contato', () => {
    for (const target of [
      'href="/"',
      'href="/sistemas/"',
      'href="https://www.tiktok.com/@artisysdev"',
      'https://wa.me/5516982338805?text='
    ]) {
      expect(html).toContain(target);
    }
    expect(html).not.toContain('href="/guia/"'); // Ainda está em outra branch.
    expect(html).not.toContain('pagamentos-artisys');
    expect(html).not.toContain('href="/devkits/catalogo/"');
  });

  it('destaca vitrine de sistemas e mantém Mercado Livre sem restaurar atalhos removidos', () => {
    const destinations = html.split('<nav class="destinations"')[1]?.split('</nav>')[0] ?? '';
    const cardIds = [...destinations.matchAll(/class="link-card[^"]*"[^>]+data-link-id="([^"]+)"/g)].map(match => match[1]);
    // 12/2026: a loja do Mercado Livre saiu dos atalhos e virou o card de sistemas prontos.
    expect(cardIds).toEqual(['sistemas']);
    expect(destinations).toContain('class="link-card" href="/sistemas/" data-link-id="sistemas"');
    expect(destinations).toContain('Sistemas ArtiSys');
    expect(destinations).not.toContain('01 — 04');
    expect(html).not.toMatch(/data-link-id="(?:site|devkits|whatsapp|obra-portal)"/);
    for (const removed of [
      'Explorar o site completo',
      'Conheça nossos sistemas',
      'DevKit Tool’s',
      'Vamos conversar?',
      'Acessar Obra na Mão',
      'ACESSOS RÁPIDOS'
    ]) {
      expect(html).not.toContain(removed);
    }
    expect(html).not.toContain('class="secondary"');
    expect((html.match(/data-link-id="academy"/g) ?? [])).toHaveLength(0);
    expect((html.match(/data-link-id="sistemas"/g) ?? [])).toHaveLength(1);
    expect((html.match(/data-link-id="mercado-livre"/g) ?? [])).toHaveLength(1);
    expect(css).toMatch(/\.destinations\s*\{[^}]*gap:\s*14px/);
    expect(read('../public/links/links-motion.js')).toContain('destinationCards.forEach');
    expect((html.match(/data-link-id="whatsapp-social"/g) ?? [])).toHaveLength(1);
    expect((html.match(/data-link-id="tiktok"/g) ?? [])).toHaveLength(1);
  });

  it('abre com duas escolhas: sob medida no WhatsApp e pronto no Mercado Livre', () => {
    const choices = html.split('<div class="choices"')[1]?.split('<section class="proof"')[0] ?? '';
    const ids = [...choices.matchAll(/data-link-id="([^"]+)"/g)].map(match => match[1]);
    expect(ids).toEqual(['diagnostico', 'mercado-livre']);
    expect(choices).toMatch(/href="https:\/\/www\.mercadolivre\.com\.br\/pagina\/artisys[^"]*" target="_blank" rel="noopener noreferrer" data-link-id="mercado-livre"/);
    expect(choices).toContain('Ver no Mercado Livre');
    expect(html).not.toMatch(/data-link-id="ml-/);
    // O WhatsApp é um botão com texto, e o topo não tira a pessoa da página.
    expect(html).toMatch(/class="whatsapp-cta"[^>]+data-link-id="whatsapp-social"/);
    expect(html).toContain('Tirar dúvida no WhatsApp');
    expect(html).not.toContain('data-link-id="site-principal"');
    expect(html.indexOf('class="choices"')).toBeLessThan(html.indexOf('class="destinations"'));
  });

  it('deixa Vitrine e Kit, inseridos pelo Worker artisys-links, abaixo da prova social', () => {
    const afterMarket = html.slice(html.indexOf('data-link-id="mercado-livre"'));
    const inserted = afterMarket.slice(0, afterMarket.indexOf('</section>'));
    expect(inserted).toContain('class="proof"');
    for (const rule of ['.products {', '.product-card {', '.product-cta {']) expect(css).toContain(rule);
  });

  it('identifica cada botão de WhatsApp na contagem', () => {
    expect(html).toMatch(/data-link-id="diagnostico" data-wa-cta="orcamento"/);
    expect(html).toMatch(/data-link-id="whatsapp-social" data-wa-cta="social-whatsapp"/);
  });

  it('mostra prova social anonimizada, sem nome de cliente', () => {
    const proof = html.split('<section class="proof"')[1]?.split('</section>')[0] ?? '';
    expect(proof).toContain('+120 vendas');
    expect((proof.match(/<figure class="proof-quote">/g) ?? [])).toHaveLength(2);
    expect(proof).toContain('Cliente do Obra na Mão');
    for (const name of ['Josileine', 'Leandro', 'Prestes', 'França']) expect(proof).not.toContain(name);
    expect(html.indexOf('class="proof"')).toBeGreaterThan(html.indexOf('class="ready-callout"'));
    expect(html.indexOf('class="proof"')).toBeLessThan(html.indexOf('class="whatsapp-cta"'));
  });

  it('usa composição glass premium sem textos acima ou abaixo do título', () => {
    const hero = html.split('<section class="intro"')[1]?.split('</section>')[0] ?? '';
    expect(hero).toContain('id="page-title"');
    expect(hero).toContain('O sistema que você viu no TikTok');
    expect(hero).toContain('está aqui.');
    expect(hero).toContain('class="hero-art" aria-hidden="true"');
    expect(hero).not.toContain('class="eyebrow"');
    expect(hero).not.toContain('class="intro-copy"');
    expect(hero).not.toContain('class="brand-emblem"');
    expect(html).not.toContain('Software para quem faz acontecer.');
    expect(html).not.toContain('Soluções, conhecimento e inovação em um só ecossistema.');
    expect(html).not.toContain('EXPLORE A ARTISYS');

    const systems = html.split('data-link-id="sistemas"')[1]?.split('</a>')[0] ?? '';
    expect(systems).toContain('Sistemas ArtiSys');
    expect(systems).toContain('Conheça todos os sistemas em detalhes.');
    expect(systems).not.toContain('ArtiSys Academy');
    expect(css).toContain('backdrop-filter: blur(');
    expect(css).toContain('-webkit-backdrop-filter: blur(');
    expect(css).toContain('@supports not');
  });

  it('mantém área de toque, hierarquia mobile e estados acessíveis', () => {
    const mobile = css.split('@media (max-width: 600px)')[1]?.split('@media (max-width: 380px)')[0] ?? '';
    expect(mobile).toContain('.intro {');
    expect(mobile).toContain('.link-card {');
    expect(mobile).toContain('.hero-art {');
    expect(css).toContain('min-height: 48px');
    expect(css).toContain(':focus-visible');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('backdrop-filter: blur(');
  });

  it('exibe TikTok @artisysdev e WhatsApp, sem Instagram ou GitHub na central', () => {
    const social = html.split('<nav class="social-nav"')[1]?.split('</nav>')[0] ?? '';
    expect(social).toContain('href="https://www.tiktok.com/@artisysdev"');
    expect(social).toContain('aria-label="TikTok da ArtiSys"');
    expect(social).toContain('data-link-id="tiktok"');

    expect(social).not.toContain('instagram.com');
    expect(social).not.toContain('github.com');
    expect(social).not.toContain('data-link-id="instagram"');
    expect(social).not.toContain('data-link-id="github"');
    expect((social.match(/<a /g) || [])).toHaveLength(1);
  });

  it('é mobile-first, navegável pelo teclado e respeita movimento reduzido', () => {
    expect(html).toContain('name="viewport"');
    expect(css).toContain(':focus-visible');
    expect(css).toContain('@media (max-width: 600px)');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('min-height: 94px');
    expect(html).not.toMatch(/<script[^>]+src=["'][^"']+google-analytics/i);
  });


  it('orquestra motions progressivas sem dependência externa e respeita movimento reduzido', () => {
    const motion = read('../public/links/links-motion.js');
    expect(html).toContain('src="/links/links-motion.js" defer');
    expect(motion).toContain('prefers-reduced-motion: reduce');
    expect(motion).toContain('Element.prototype.animate');
    expect(motion).toContain('requestAnimationFrame');
    expect(motion).toContain('pointermove');
    expect(motion).toContain('activeAnimations.forEach((animation) => animation.cancel())');
    expect(motion).toContain('fill: "backwards"');
    expect(motion).not.toMatch(/https?:\/\/|fetch\(|\bimport\s+|\bgsap\b/i);
    expect(css).toContain('@keyframes glass-sheen');
    expect(css).toContain('@media (hover: hover) and (pointer: fine)');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('registra apenas eventos agregados dos destinos, sem alterar hrefs ou exigir serviço externo', () => {
    const script = read('../public/links/links-analytics.js');
    expect(html).toContain('src="/links/links-analytics.js" defer');
    for (const id of ['site-logo', 'diagnostico', 'sistemas', 'mercado-livre', 'tiktok', 'whatsapp-social']) {
      expect(html).toContain('data-link-id="' + id + '"');
      expect(script).toContain("'" + id + "'");
    }
    expect(script).toContain("record({ type: 'view' })");
    expect(html).not.toContain('href="/academy"');
    expect(html).toContain('Central ArtiSys | Sistemas e canais oficiais');
    expect(script).toContain('navigator.sendBeacon');
    expect(script).toContain("document.addEventListener('click'");
    expect(script).toContain("credentials: 'omit'");
    expect(script).not.toMatch(/google-analytics|facebook\.com\/tr|hotjar|localStorage|sessionStorage|document\.cookie/);
  });

  it('envia o rótulo da publicação de origem lido da URL, sem armazenar nada no navegador', () => {
    const script = read('../public/links/links-analytics.js');
    expect(script).toContain('campaignSource');
    expect(script).toContain('(tt|ig|yt|bio|ads|mail)-[a-z0-9]{1,12}');
    expect(script).toContain("params.get('s')");
    expect(script).not.toMatch(/sessionStorage|localStorage|document\.cookie/);
  });

  it('não substitui a landing, checkout nem interfere na roteirização da API', () => {
    const landing = read('../index.html');
    const workerConfig = read('../wrangler.jsonc');
    expect(landing).toContain('id="hero-title"');
    expect(landing).toContain('href="./sistema.html#portal"');
    expect(workerConfig).toContain('"/api/*"');
    expect(workerConfig).toContain('"not_found_handling": "single-page-application"');
    expect(read('../seo.config.mjs')).toContain("path: '/links'");
  });
});
