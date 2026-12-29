// Gera /obras/ e as páginas do guia. Os textos ficam em conteudo-obras-textos.mjs.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { artisysSeoConfig } from '../../seo.config.mjs';
import { buildPageSeo, renderHeadTags } from '../../vendor/artisys-seo/technical.mjs';
import { ATUALIZADO, GUIA } from './conteudo-obras-seo.mjs';
import { FONTES, PAGINAS } from './conteudo-obras-textos.mjs';
import { TONS, VISUAL, telaDoSistema } from './conteudo-obras-visual.mjs';

const saida = new URL('../../public/obras/', import.meta.url);
const id = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const data = ATUALIZADO.split('-').reverse().join('/');
const baixar = '<div class="baixar"><a class="btn btn-primary" href="/obras-arquivos/modelo-rdo.xlsx" download>Baixar modelo de RDO em Excel</a><a class="btn" href="/obras-arquivos/modelo-rdo.pdf" download>Baixar em PDF</a></div>';

const chamada = (texto, slug) => `<aside class="chamada" aria-labelledby="chamada-titulo"><div class="wrap chamada-grade"><div><h2 id="chamada-titulo">Faça isso no Obra na Mão</h2><p>${texto}</p><a class="btn btn-primary" href="/sistemas/obra-na-mao/">Ver o sistema</a><small>R$ 299,90 por ano, sem mensalidade</small></div><figure>${telaDoSistema(slug)}</figure></div></aside>`;

const abertura = (tom, texto, visual) => `<section class="hero"><div class="wrap hero-grid tom-${tom}"><div class="hero-copy">${texto}</div><div class="hero-visual">${visual}</div></div></section>`;

// O valor não se separa do R$ na quebra de linha.
const juntarReais = (html) => html.replaceAll('− R$', '−\u00a0R$').replaceAll('R$ ', () => 'R$&nbsp;');

const moldura = (caminho, corpo) => `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#ffffff">
  ${renderHeadTags(buildPageSeo(artisysSeoConfig, caminho))}
  <link rel="icon" type="image/png" sizes="32x32" href="/icons/artisys-favicon-32.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/icons/artisys-apple-touch-icon.png">
  <link rel="stylesheet" href="/marca.css">
  <link rel="stylesheet" href="/movimento.css">
  <script src="/movimento.js"></script>
  <link rel="stylesheet" href="/sistemas/obra-na-mao-media/obra-na-mao.css">
  <link rel="stylesheet" href="/obras-arquivos/guia.css">
</head>
<body class="guia-obras">
  <a class="skip-link" href="#conteudo">Ir para o conteúdo</a>
  <header class="topbar"><div class="wrap topbar-inner">
    <a class="brand marca" href="/" aria-label="ArtiSys, página inicial"><img src="/images/home/logo.webp" width="38" height="38" alt="">ArtiSys</a>
    <nav class="topnav" aria-label="Guia"><a href="/obras/">Guia de obras</a><a href="/obras/modelo-de-rdo/">Modelo de RDO</a></nav>
    <a class="btn btn-ghost" href="/sistemas/obra-na-mao/">Obra na Mão</a>
  </div></header>
  <main id="conteudo">${juntarReais(corpo)}</main>
  <footer class="footer"><div class="wrap footer-inner"><span>ArtiSys · Ribeirão Preto, SP</span><a href="/obras/">Guia de obras</a><a href="/sistemas/obra-na-mao/">Obra na Mão</a><a href="/">Página inicial</a></div></footer>
</body>
</html>
`;

function renderArtigo(p) {
  const outras = PAGINAS.filter((x) => x.slug !== p.slug);
  const fontes = p.fontes.map((k) => { const [nome, url] = FONTES[k]; return `<li><a href="${url}" target="_blank" rel="noopener">${nome}</a></li>`; });
  if (p.nota5626) fontes.push('<li>ABNT NBR 5626:2020, Sistemas prediais de água fria e água quente (norma vendida pela ABNT)</li>');
  const [assunto, visual] = VISUAL[p.slug];
  const irmas = PAGINAS.filter((x) => x.slug !== p.slug && VISUAL[x.slug][0] === assunto);
  return moldura(`/obras/${p.slug}`, `
    <div class="wrap"><nav class="trilha" aria-label="Você está em"><a href="/">Início</a><a href="/obras/">Guia de obras</a><span aria-current="page">${p.menu}</span></nav></div>
    <article>
      ${abertura(TONS[assunto], `<h1>${p.titulo}</h1><p class="lead">${p.resposta}</p>${p.download ? baixar : ''}`, visual())}
      <div class="wrap leitura">
        <aside class="lateral"><nav aria-label="Nesta página"><strong>Nesta página</strong><ul>${p.blocos.map(([t]) => `<li><a href="#${id(t)}">${t}</a></li>`).join('')}<li><a href="#duvidas">Dúvidas comuns</a></li></ul></nav></aside>
        <div class="artigo">
          ${p.blocos.map(([t, html]) => `<section aria-labelledby="${id(t)}"><h2 id="${id(t)}">${t}</h2>${html}</section>`).join('\n          ')}
          <section class="duvidas" aria-labelledby="duvidas"><h2 id="duvidas">Dúvidas comuns</h2>${p.faq.map(([q, r]) => `<h3>${q}</h3><p>${r}</p>`).join('')}</section>
          ${fontes.length ? `<section class="fontes" aria-labelledby="fontes"><h2 id="fontes">Fontes</h2><ul>${fontes.join('')}</ul></section>` : ''}
          <p class="autoria">${p.aviso ? p.aviso + ' ' : ''}Escrito pela ArtiSys, que faz o Obra na Mão. Atualizado em <time datetime="${ATUALIZADO}">${data}</time>.</p>
        </div>
      </div>
      ${chamada(p.produto, p.slug)}
    </article>
    <nav class="wrap continue" aria-labelledby="continue"><h2 id="continue">Continue no guia</h2><ul class="cartoes">${[...irmas, ...outras.filter((x) => !irmas.includes(x))].slice(0, 3).map(cartao).join('')}</ul><a class="btn" href="/obras/">Ver o guia inteiro</a></nav>`);
}

const cartao = (p) => `<li class="tom-${TONS[VISUAL[p.slug][0]]}"><a href="/obras/${p.slug}/"><strong>${p.menu}</strong><span>${p.descricao}</span></a></li>`;

const GRUPOS = [
  ['planejar', 'Planejar e contratar', 'O orçamento define o preço. O cronograma define o prazo. O aditivo mantém os dois de pé quando o cliente muda de ideia.'],
  ['registrar', 'Registrar o dia', 'O RDO guarda o que aconteceu, onde e por quê. As outras contas usam esse registro.'],
  ['comprar', 'Comprar e controlar material', 'Do pedido ao que foi instalado, sem perder nada no caminho.'],
  ['receber', 'Receber e lucrar', 'Quanto dá para cobrar, quando o dinheiro entra e quanto sobra.'],
];

function renderGuia() {
  const p = PAGINAS.find((x) => x.slug === 'modelo-de-rdo');
  return moldura('/obras', `
    <div class="wrap"><nav class="trilha" aria-label="Você está em"><a href="/">Início</a><span aria-current="page">Guia de obras</span></nav></div>
    ${abertura('azul', `<h1>${GUIA.titulo}</h1><p class="lead">Guia gratuito para quem toca obra, do orçamento ao dinheiro na conta. Cada página traz a conta pronta, com exemplo.</p>${baixar}`, VISUAL[p.slug][1]())}
    ${GRUPOS.map(([g, titulo, texto]) => `<section class="wrap grupo" aria-labelledby="${g}"><div class="grupo-topo"><h2 id="${g}">${titulo}</h2><p>${texto}</p></div><ul class="cartoes">${PAGINAS.filter((x) => VISUAL[x.slug][0] === g).map(cartao).join('')}</ul></section>`).join('')}
    ${chamada('Orçamento, RDO, estoque, medição e financeiro usam a mesma obra e a mesma etapa. Você lança uma vez, e a informação aparece onde precisa.')}`);
}

export function gerarConteudoObras() {
  rmSync(saida, { recursive: true, force: true });
  mkdirSync(saida, { recursive: true });
  writeFileSync(new URL('index.html', saida), renderGuia());
  for (const p of PAGINAS) {
    mkdirSync(new URL(`${p.slug}/`, saida));
    writeFileSync(new URL(`${p.slug}/index.html`, saida), renderArtigo(p));
  }
  return PAGINAS.length + 1;
}
