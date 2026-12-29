// Gera /obras/ e as páginas do guia. Os textos ficam em conteudo-obras-textos.mjs.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { artisysSeoConfig } from '../../seo.config.mjs';
import { buildPageSeo, renderHeadTags } from '../../vendor/artisys-seo/technical.mjs';
import { ATUALIZADO, GUIA } from './conteudo-obras-seo.mjs';
import { FONTES, PAGINAS } from './conteudo-obras-textos.mjs';

const saida = new URL('../../public/obras/', import.meta.url);
const id = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const data = ATUALIZADO.split('-').reverse().join('/');
const baixar = '<div class="baixar"><a class="btn btn-primary" href="/obras-arquivos/modelo-rdo.xlsx" download>Baixar modelo de RDO em Excel</a><a class="btn" href="/obras-arquivos/modelo-rdo.pdf" download>Baixar em PDF</a></div>';

const chamada = (texto) => `<aside class="chamada" aria-labelledby="chamada-titulo"><div><h2 id="chamada-titulo">Faça isso sem planilha</h2><p>${texto}</p></div><div class="chamada-acoes"><a class="btn btn-primary" href="/sistemas/obra-na-mao/">Ver o Obra na Mão</a><span>R$ 299,90 por ano, sem mensalidade</span></div></aside>`;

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
  return moldura(`/obras/${p.slug}`, `
    <article class="wrap artigo">
      <nav class="trilha" aria-label="Você está em"><a href="/">Início</a><a href="/obras/">Guia de obras</a><span aria-current="page">${p.menu}</span></nav>
      <h1>${p.titulo}</h1>
      <p class="autoria">Pela ArtiSys, que faz o Obra na Mão. Atualizado em <time datetime="${ATUALIZADO}">${data}</time>.</p>
      <p class="resposta">${p.resposta}</p>
      ${p.download ? baixar : ''}
      <nav class="nesta" aria-label="Nesta página"><strong>Nesta página</strong><ul>${p.blocos.map(([t]) => `<li><a href="#${id(t)}">${t}</a></li>`).join('')}<li><a href="#duvidas">Dúvidas comuns</a></li></ul></nav>
      ${p.blocos.map(([t, html]) => `<section aria-labelledby="${id(t)}"><h2 id="${id(t)}">${t}</h2>${html}</section>`).join('\n      ')}
      <section aria-labelledby="duvidas"><h2 id="duvidas">Dúvidas comuns</h2>${p.faq.map(([q, r]) => `<h3>${q}</h3><p>${r}</p>`).join('')}</section>
      ${p.aviso ? `<p class="nota">${p.aviso}</p>` : ''}
      ${fontes.length ? `<section class="fontes" aria-labelledby="fontes"><h2 id="fontes">Fontes</h2><ul>${fontes.join('')}</ul></section>` : ''}
      ${chamada(p.produto)}
      <nav class="continue" aria-labelledby="continue"><h2 id="continue">Continue no guia</h2><ul>${outras.map((x) => `<li><a href="/obras/${x.slug}/">${x.menu}</a></li>`).join('')}</ul></nav>
    </article>`);
}

function renderGuia() {
  const item = (slug) => { const p = PAGINAS.find((x) => x.slug === slug); return `<li><a href="/obras/${p.slug}/"><strong>${p.menu}</strong><span>${p.descricao}</span></a></li>`; };
  const grupo = (titulo, texto, slugs) => `<section aria-labelledby="${id(titulo)}"><h2 id="${id(titulo)}">${titulo}</h2><p>${texto}</p><ul class="indice">${slugs.map(item).join('')}</ul></section>`;
  return moldura('/obras', `
    <div class="wrap artigo guia">
      <nav class="trilha" aria-label="Você está em"><a href="/">Início</a><span aria-current="page">Guia de obras</span></nav>
      <h1>${GUIA.titulo}</h1>
      <p class="resposta">Controlar uma obra é responder quatro perguntas toda semana: o que foi feito, quanto material foi usado, quanto dá para cobrar e quanto sobra. Uma depende da outra, e tudo começa no registro do dia.</p>
      ${baixar}
      ${grupo('Registrar o dia', 'O relatório diário guarda o que aconteceu, onde e por quê. As outras contas usam esse registro.', ['como-preencher-rdo', 'modelo-de-rdo', 'rdo-e-obrigatorio', 'rdo-instalacao-hidraulica'])}
      ${grupo('Controlar o que entra e o que sai', 'Material e medição são os dois lados da mesma obra: o que você gastou e o que pode cobrar.', ['controle-de-material', 'medicao-de-obra'])}
      ${grupo('Saber o resultado', 'Com custo e avanço por etapa, dá para corrigir a obra enquanto ela ainda está aberta.', ['lucro-da-obra'])}
      ${chamada('RDO, estoque, medição e financeiro usam a mesma obra e a mesma etapa. Você lança uma vez, e a informação aparece onde precisa.')}
    </div>`);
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
