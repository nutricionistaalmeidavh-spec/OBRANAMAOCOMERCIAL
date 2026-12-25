import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ctas from '../public/sistemas/whatsapp-ctas.json';
import { HOME_DESTINATIONS } from '../cloudflare/marketing-analytics';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const home = read('../index.html');
const ramos = ['obra', 'loja', 'consultorio', 'clinica', 'advocacia', 'outro'];

describe('página inicial por ramo', () => {
  it('tem aba, painel, opção no formulário e contagem própria para cada ramo', () => {
    expect([...home.matchAll(/data-ramo="([^"]+)"/g)].map(m => m[1])).toEqual(ramos);
    for (const ramo of ramos) {
      expect(home).toContain(`id="painel-${ramo}" role="tabpanel" aria-labelledby="aba-${ramo}"`);
      expect(home).toContain(`<option value="${ramo}">`);
      expect(home).toContain(`data-wa-cta="ramo-${ramo}"`);
      expect(ctas.home).toContain(`ramo-${ramo}`);
      expect(HOME_DESTINATIONS.map(x => x.id)).toContain(`ramo-${ramo}`);
    }
  });

  it('usa os mesmos nomes de botão no navegador e no servidor', () => {
    const tracker = read('../public/sistemas/whatsapp-attribution.js');
    expect(JSON.parse(tracker.match(/const ctas=(\{.+?\});/)![1]).home).toEqual(ctas.home);
  });

  it('mantém o acesso dos clientes e um único número de WhatsApp', () => {
    expect(home).toContain('class="nav-login" href="./sistema.html#portal"');
    expect(new Set([...home.matchAll(/wa\.me\/(\d+)/g)].map(m => m[1]))).toEqual(new Set(['5516982338805']));
  });

  it('destaca o Obra na Mão e deixa os demais sistemas só no rodapé', () => {
    expect(home).toContain('href="/sistemas/obra-na-mao/"');
    // Única exceção: o anúncio do NutriWay, dentro do ramo Nutrição.
    const clinica = home.split('id="painel-clinica"')[1].split('</article>')[0];
    expect(home.match(/mercadolivre\.com\.br/g)).toHaveLength(1);
    expect(clinica).toContain('href="https://produto.mercadolivre.com.br/MLB-8231818100-');
    expect(home.match(/href="\/outros-sistemas\/"/g)).toHaveLength(1);
    expect(home.indexOf('href="/outros-sistemas/"')).toBeGreaterThan(home.indexOf('<footer'));
    expect(home).not.toMatch(/href="\/(sistemas|links)\/"/);
  });

  it('mostra a faixa de rastreio só na loja a do paciente só na clínica e a do corpo em 3D só na nutrição', () => {
    const faixas = [...home.matchAll(/<section class="rua[^>]*id="([^"]+)" data-so-ramo="([^"]+)"[^>]* hidden>/g)].map(m => [m[1], m[2]]);
    expect(faixas).toEqual([['corpo', 'clinica'], ['paciente', 'consultorio'], ['rua', 'loja']]);
    expect(home.match(/<section class="rua/g)).toHaveLength(3);
    expect(existsSync(new URL('../public/videos/home/corpo-3d.mp4', import.meta.url))).toBe(true);
  });

  it('não mostra preço para loja, clínica, advocacia nem sob medida', () => {
    for (const ramo of ramos.slice(1)) {
      const painel = home.split(`id="painel-${ramo}"`)[1].split('</article>')[0];
      expect(painel).not.toContain('R$');
    }
  });

  it('não deixa texto por preencher nem imagem faltando', () => {
    expect(home.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '')).not.toMatch(/\[[^\]]*\]/);
    const imagens = [...home.matchAll(/\/images\/home\/[a-z0-9-]+\.webp/g)].map(m => m[0]);
    expect(imagens.length).toBeGreaterThan(8);
    for (const src of new Set(imagens)) expect(existsSync(new URL(`../public${src}`, import.meta.url)), src).toBe(true);
  });
});
