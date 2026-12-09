// Landing dedicada do Obra na Mão. Gerada por generate-product-pages.mjs no lugar do template genérico.
// Prints em /sistemas/obra-na-mao-media/ vêm do app real com dados de demonstração.
const MEDIA = '/sistemas/obra-na-mao-media';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const pains = [
  ['RDO no caderno ou no WhatsApp', 'O diário se perde, ninguém acha a foto e o cliente pede o relatório de três semanas atrás.'],
  ['Material sumindo da obra', 'Comprou, chegou parcial, foi para outra obra e ninguém registrou o saldo.'],
  ['Medição e financeiro em planilhas soltas', 'Você só descobre se a obra deu lucro quando ela já acabou.'],
];

const features = [
  ['rdo', 'Diário de obra (RDO)', 'Registre por dia a etapa, a equipe, os equipamentos, o clima, as ocorrências e os anexos. Saia com o PDF pronto para o cliente.'],
  ['estoque', 'Estoque por obra', 'Entradas, saídas e saldo de cada material por obra e etapa. Pedidos de compra, notas recebidas e importação de planilha.'],
  ['obras', 'Obras, etapas e planejamento', 'Contrato, avanço físico, etapas e subetapas, previsto e realizado em uma tela, com a obra atual sempre no contexto.'],
  ['medicoes', 'Medições', 'Medições por contrato e etapa, com retenções e descontos, ligadas direto ao contas a receber.'],
  ['dre', 'Financeiro e DRE por obra', 'Contas a pagar e receber, fluxo de caixa e DRE por empresa e por obra. Você vê a margem enquanto a obra ainda está rodando.'],
  ['painel', 'Painel de comando', 'Receitas, despesas, resultado, contas vencidas e status das obras em uma única visão.'],
];

const faq = [
  ['O pagamento é mensal?', 'Não. É pagamento único, sem mensalidade.'],
  ['Em que computador ele roda?', 'O sistema principal é um aplicativo para Windows. Ele vem com um complemento web para acompanhar e registrar pelo celular.'],
  ['Funciona para mais de uma obra e mais de uma empresa?', 'Sim. Você cadastra várias obras e empresas, e cada tela filtra por empresa, obra e período.'],
  ['Consigo trazer o que eu já tenho em planilha?', 'Sim. Obras, materiais e outros cadastros podem ser importados por planilha.'],
  ['Como recebo depois de comprar?', 'Após o pagamento, você recebe por e-mail o acesso, a licença e o link de download.'],
  ['Já sou cliente. Por onde eu entro?', 'Pelo botão "Já sou cliente", no topo e no fim desta página.'],
];

export function renderObraNaMaoPage(product, { headTags }) {
  const buy = (label, cls = 'btn btn-primary') => `<a class="${cls}" data-product-cta href="${esc(product.ctaHref)}">${esc(label)}</a>`;
  const access = `<a class="btn btn-ghost" href="${esc(product.accessHref)}">Já sou cliente</a>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#0f1b2d">
  ${headTags}
  <link rel="icon" type="image/png" sizes="32x32" href="/icons/artisys-favicon-32.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/icons/artisys-apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="${MEDIA}/obra-na-mao.css">
</head>
<body>
  <a class="skip-link" href="#conteudo">Ir para o conteúdo</a>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand" href="/" aria-label="ArtiSys, página inicial"><img src="/artisys-logo.svg" alt="ArtiSys" width="120" height="32"></a>
      <nav class="topnav" aria-label="Seções">
        <a href="#recursos">Recursos</a><a href="#telas">Telas</a><a href="#preco">Preço</a><a href="#duvidas">Dúvidas</a>
      </nav>
      ${access}
    </div>
  </header>
  <main id="conteudo">
    <section class="hero" aria-labelledby="product-title">
      <div class="wrap hero-grid">
        <div class="hero-copy">
          <p class="eyebrow">Obra na Mão · gestão de obras</p>
          <h1 id="product-title">Sua obra sob controle, <em>do canteiro ao escritório.</em></h1>
          <p class="lead">RDO, estoque, medições e financeiro de cada obra em um só sistema. Feito dentro de uma empresa de instalações que usa o sistema no dia a dia.</p>
          <div class="hero-actions">${buy('Comprar por ' + product.priceLabel)}${access}</div>
          <ul class="hero-points"><li>Pagamento único, sem mensalidade</li><li>Windows + acesso pelo celular</li><li>Várias obras e empresas</li></ul>
        </div>
        <figure class="hero-shot">
          <a href="#telas"><img src="${MEDIA}/painel.webp" width="1440" height="900" alt="Painel de comando do Obra na Mão com receitas, despesas, resultado e status das obras." fetchpriority="high" decoding="async"></a>
          <figcaption>Tela real do sistema · dados de demonstração</figcaption>
        </figure>
      </div>
    </section>

    <section class="band" aria-labelledby="dores-title">
      <div class="wrap">
        <p class="kicker">Se isso acontece na sua obra</p>
        <h2 id="dores-title">O problema não é falta de esforço. É informação espalhada.</h2>
        <div class="pain-grid">${pains.map(([t, d]) => `<article class="pain"><h3>${esc(t)}</h3><p>${esc(d)}</p></article>`).join('')}</div>
      </div>
    </section>

    <section class="section" id="recursos" aria-labelledby="recursos-title">
      <div class="wrap">
        <p class="kicker">O que o Obra na Mão faz</p>
        <h2 id="recursos-title">Tudo que acontece na obra, registrado e ligado.</h2>
        <p class="section-lead">O RDO, o estoque, a medição e o financeiro usam a mesma obra, a mesma etapa e a mesma equipe. Você lança uma vez e a informação aparece onde precisa.</p>
        <div class="feature-grid">${features.map(([, t, d]) => `<article class="feature"><h3>${esc(t)}</h3><p>${esc(d)}</p></article>`).join('')}</div>
      </div>
    </section>

    <section class="section section-dark" id="telas" aria-labelledby="telas-title">
      <div class="wrap">
        <p class="kicker">Telas reais</p>
        <h2 id="telas-title">Veja o sistema antes de comprar.</h2>
        <div class="gallery">${features.filter(([k]) => k !== 'painel' && k !== 'medicoes').map(([k, t]) => `<figure><img src="${MEDIA}/${k}.webp" width="1440" height="900" loading="lazy" decoding="async" alt="Tela de ${esc(t)} do Obra na Mão."><figcaption>${esc(t)}</figcaption></figure>`).join('')}</div>
        <p class="note">Capturas do aplicativo com dados de demonstração.</p>
      </div>
    </section>

    <section class="section" aria-labelledby="prova-title">
      <div class="wrap proof">
        <div>
          <p class="kicker">Quem usa</p>
          <h2 id="prova-title">Nasceu dentro de uma obra de verdade.</h2>
          <p class="section-lead">O Obra na Mão foi construído a partir da rotina real de uma empresa de instalações hidráulicas em Ribeirão Preto (SP) e evolui com os pedidos de quem usa.</p>
        </div>
        <blockquote class="quote"><p>“Muito bom, fácil, rápido e objetivo.”</p><footer>Cliente do Obra na Mão</footer></blockquote>
      </div>
    </section>

    <section class="section section-soft" aria-labelledby="como-title">
      <div class="wrap">
        <p class="kicker">Como começar</p>
        <h2 id="como-title">Da compra ao uso em quatro passos.</h2>
        <ol class="steps">
          <li><strong>Compre</strong><span>Pagamento único de ${esc(product.priceLabel)}.</span></li>
          <li><strong>Receba o acesso</strong><span>Licença e link de download chegam no seu e-mail.</span></li>
          <li><strong>Cadastre ou importe</strong><span>Empresa, obras e materiais, à mão ou por planilha.</span></li>
          <li><strong>Use no dia a dia</strong><span>RDO, estoque e financeiro alimentando o mesmo painel.</span></li>
        </ol>
      </div>
    </section>

    <section class="section" id="preco" aria-labelledby="preco-title">
      <div class="wrap price-card">
        <div>
          <p class="kicker">Preço</p>
          <h2 id="preco-title">${esc(product.priceLabel)} <small>pagamento único</small></h2>
          <ul class="checks"><li>RDO, estoque, compras e medições</li><li>Financeiro, fluxo de caixa e DRE por obra</li><li>Várias obras e empresas</li><li>Complemento web para o celular</li><li>Importação de planilhas e relatórios em PDF</li></ul>
        </div>
        <div class="price-actions">${buy('Comprar Obra na Mão')}<a class="link" href="https://wa.me/5516982338805?text=${encodeURIComponent('Olá, vim pela página do Obra na Mão e tenho uma dúvida.')}" target="_blank" rel="noopener">Tirar dúvida no WhatsApp</a></div>
      </div>
    </section>

    <section class="section section-soft" id="duvidas" aria-labelledby="faq-title">
      <div class="wrap narrow">
        <p class="kicker">Perguntas frequentes</p>
        <h2 id="faq-title">Antes de comprar.</h2>
        <div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
      </div>
    </section>
  </main>
  <footer class="footer"><div class="wrap footer-inner"><span>Obra na Mão · ArtiSys</span><a href="/sistemas/">Todos os sistemas</a><a href="/">Página inicial</a></div></footer>
</body>
</html>
`;
}
