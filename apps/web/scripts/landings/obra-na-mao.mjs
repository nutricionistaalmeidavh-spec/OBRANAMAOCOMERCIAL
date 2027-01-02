// Landing dedicada do Obra na Mão. Gerada por generate-product-pages.mjs no lugar do template genérico.
// Prints em /sistemas/obra-na-mao-media/ vêm do app real com dados de demonstração.
import { renderSalesLinks } from './sales-links.mjs';
import { COMPRA_PELO_WHATSAPP, linkDeCompra, marcaDeCompra, textoDeCompra } from './compra.mjs';

const MEDIA = '/sistemas/obra-na-mao-media';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Gráfico de demonstração, de julho a dezembro, em milhares de reais. Os números são só dele, não da tela painel.webp.
const GRAFICO = `<div class="grafico" data-mov="grafico" role="img" aria-label="De julho a dezembro, dados de demonstração. Em dezembro: receitas de R$ 91.000, despesas de R$ 52.000 e resultado de R$ 39.000"><dl class="grafico-numeros"><div style="--cor:#0257e6"><dt>Receitas</dt><dd data-serie="52,142,71,58,84,91">R$ 91.000</dd></div><div style="--cor:#12806a"><dt>Despesas</dt><dd data-serie="31,38,40,36,47,52">R$ 52.000</dd></div><div style="--cor:#6d28d9"><dt>Resultado</dt><dd data-serie="21,104,31,22,37,39">R$ 39.000</dd></div></dl><div class="grafico-area"><svg viewBox="0 0 600 240" preserveAspectRatio="none" aria-hidden="true"><path d="M0 1H600M0 60H600M0 120H600M0 180H600M0 239H600" stroke="#dfe6f2" stroke-width="1.5" vector-effect="non-scaling-stroke"/><g class="grafico-curvas" fill="none"><path d="M0 162C54 162 66 27 120 27C174 27 186 133.5 240 133.5C294 133.5 306 153 360 153C414 153 426 114 480 114C534 114 546 103.5 600 103.5V240H0Z" fill="#dce8ff" opacity=".8"/><path d="M0 193.5C54 193.5 66 183 120 183C174 183 186 180 240 180C294 180 306 186 360 186C414 186 426 169.5 480 169.5C534 169.5 546 162 600 162V240H0Z" fill="#cfe9e2" opacity=".75"/><g stroke-width="4" stroke-linecap="round"><path d="M0 162C54 162 66 27 120 27C174 27 186 133.5 240 133.5C294 133.5 306 153 360 153C414 153 426 114 480 114C534 114 546 103.5 600 103.5" stroke="#0257e6" vector-effect="non-scaling-stroke"/><path d="M0 193.5C54 193.5 66 183 120 183C174 183 186 180 240 180C294 180 306 186 360 186C414 186 426 169.5 480 169.5C534 169.5 546 162 600 162" stroke="#12806a" vector-effect="non-scaling-stroke"/></g></g></svg><ul class="grafico-meses"><li>jul</li><li>ago</li><li>set</li><li>out</li><li>nov</li><li>dez</li></ul></div></div>`;

const showcase = [
  ['rdo', 'Diário de obra', 'O RDO de cada dia, sem caderno.', 'Data, etapa, clima, atividades e status de cada dia de obra, em uma lista que você filtra por obra e etapa.', ['Equipe, equipamentos, ocorrências e anexos', 'Materiais usados ligados ao dia', 'PDF pronto para mandar ao cliente']],
  ['celular', 'No celular', 'A equipe registra direto do canteiro.', 'O encarregado abre o dia, marca a presença e fecha o RDO pelo celular. O escritório recebe na mesma obra. O acesso web e celular é uma assinatura à parte.', ['Presença e etapa de cada pessoa', 'Tarefas e pendências da obra', 'RDO revisado e fechado no fim do dia']],
  ['estoque', 'Estoque por obra', 'Quanto entrou, quanto saiu e quanto sobrou.', 'Cada material tem entradas, saídas e saldo por obra e etapa. A entrega parcial do fornecedor fica registrada.', ['Pedidos de compra e notas recebidas', 'Histórico de movimentações', 'Importação por planilha, Excel ou CSV']],
  ['painel', 'Painel de comando', 'A empresa inteira em uma tela.', 'Receitas, despesas, resultado, contas vencidas e a evolução mês a mês, com o status de todas as obras ao lado.', ['Margem calculada automaticamente', 'Volume contratado e saldo a medir', 'Filtro por empresa e período']],
  ['obras', 'Obras', 'Todas as obras, cada uma com seus números.', 'Contrato, início, previsão e avanço físico de cada obra. Você troca de obra sem perder o contexto.', ['Várias obras e empresas', 'Etapas, subetapas e planejamento', 'Medições ligadas ao contas a receber']],
  ['caixa', 'Fluxo de caixa', 'Veja o aperto antes de ele chegar.', 'O painel soma o que está em conta, o que vai entrar e o que vai sair nos próximos 30 dias, e marca o dia de menor saldo.', ['Contas vencidas e recebimentos atrasados no topo', 'Medição aprovada que falta faturar', 'Previsão por obra ou da empresa inteira']],
  ['contas', 'Contas a pagar e receber', 'O que venceu e o que falta pagar.', 'Cada conta tem obra, categoria, vencimento e situação. O pagamento em parte também fica registrado.', ['Busca e filtro por empresa, obra e período', 'Totais pagos, em aberto e vencidos', 'Histórico de cada baixa']],
  ['folha', 'Folha de pagamento', 'O que cada pessoa recebe e o que falta pagar.', 'A folha do mês separa as quinzenas e mostra salário, adicionais, benefícios e descontos de cada pessoa.', ['Filtro por empresa e obra', 'Importação por planilha', 'Exporta em Excel e PDF']],
  ['dre', 'Financeiro e DRE', 'Saiba se a obra dá lucro enquanto ela roda.', 'DRE por empresa, obra e competência, com previsto e realizado lado a lado. Exporta para CSV.', ['Receitas e despesas por categoria', 'Visão mensal ou anual', 'Resultado por competência']],
];

const faq = [
  ['Como funciona o pagamento?', 'O programa para Windows tem licença anual: você paga uma vez por ano, sem mensalidade. Dá menos de R$ 25 por mês. O acesso web e celular é uma assinatura à parte.'],
  ['Em que computador ele roda?', 'O sistema principal é um aplicativo para Windows. Ele também funciona em outros computadores da mesma rede.'],
  ['Dá para usar pelo navegador ou celular?', 'Sim, com o acesso web, contratado à parte: R$ 170 por mês ou R$ 1.499 por ano, em até 6x. Para contratar, chame no WhatsApp.'],
  ['Funciona para mais de uma obra e mais de uma empresa?', 'Sim. Você cadastra várias obras e empresas, e cada tela filtra por empresa, obra e período.'],
  ['Consigo trazer o que eu já tenho em planilha?', 'Sim. Obras, materiais e outros cadastros podem ser importados por planilha.'],
  ['Como recebo depois de comprar?', COMPRA_PELO_WHATSAPP
    ? 'Você combina o pagamento com a gente pelo WhatsApp e, depois de confirmado, recebe o acesso, a licença e o link de download.'
    : 'Após o pagamento, você recebe por e-mail o acesso, a licença e o link de download.'],
  ['Já sou cliente. Por onde eu entro?', 'Pelo botão "Já sou cliente", no topo e no fim desta página.'],
];

export function renderObraNaMaoPage(product, { headTags }) {
  const buy = (label, posicao, cls = 'btn btn-primary') => `<a class="${cls}" data-product-cta${marcaDeCompra(product, posicao)} href="${esc(linkDeCompra(product))}"${COMPRA_PELO_WHATSAPP ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(textoDeCompra(product, label))}</a>`;
  const access = `<a class="btn btn-ghost" href="${esc(product.accessHref)}">Já sou cliente</a>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#ffffff">
  ${headTags}
  <link rel="icon" type="image/png" sizes="32x32" href="/icons/artisys-favicon-32.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/icons/artisys-apple-touch-icon.png">
  <link rel="stylesheet" href="/marca.css">
  <link rel="stylesheet" href="/movimento.css">
  <script src="/movimento.js"></script>
  <link rel="stylesheet" href="${MEDIA}/obra-na-mao.css">
</head>
<body>
  <a class="skip-link" href="#conteudo">Ir para o conteúdo</a>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand marca" href="/" aria-label="ArtiSys, página inicial"><img src="/images/home/logo.webp" width="38" height="38" alt="">ArtiSys</a>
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
          <h1 id="product-title">O RDO de hoje, o material que chegou e <em>quanto a obra já deu de lucro.</em></h1>
          <p class="lead">Tudo na mesma tela. O Obra na Mão foi feito dentro de uma empresa de instalações hidráulicas, para resolver a bagunça de caderno, WhatsApp e planilha que toda obra tem.</p>
          <div class="hero-actions">${buy('Comprar por ' + product.priceLabel + '/ano', 'topo')}${renderSalesLinks(product, 'topo', { button: 'btn btn-ghost', text: 'btn btn-whatsapp' })}${access}</div>
          <ul class="hero-points"><li>Licença anual, sem mensalidade</li><li>Programa para Windows</li><li>Várias obras e empresas</li></ul>
        </div>
        <figure class="hero-shot">
          <a href="#telas"><img src="${MEDIA}/painel.webp" width="1440" height="900" alt="Painel do Obra na Mão com o que precisa de atenção, o caixa dos próximos 30 dias e o resultado do mês." fetchpriority="high" decoding="async"></a>
          <figcaption>Tela real do sistema · dados de demonstração</figcaption>
        </figure>
      </div>
    </section>

    <section class="band" aria-labelledby="dia-title">
      <div class="wrap">
        <p class="kicker">Um dia de obra com o Obra na Mão</p>
        <h2 id="dia-title">Cada coisa lançada uma vez. Aparece em todo lugar que precisa.</h2>
        <ol class="day">
          <li><time>7h</time><div><h3>Encarregado abre o RDO</h3><p>Equipe, clima, etapa do dia e foto da frente de serviço. Pelo celular, no canteiro.</p></div></li>
          <li><time>10h</time><div><h3>Chega o caminhão de material</h3><p>Entrada no estoque da obra a partir do pedido de compra. O saldo atualiza na hora, e a entrega parcial fica registrada.</p></div></li>
          <li><time>15h</time><div><h3>Medição da etapa</h3><p>Você mede o que foi executado e o valor já vai para o contas a receber, com retenção calculada.</p></div></li>
          <li><time>18h</time><div><h3>Você fecha o dia no escritório</h3><p>O painel mostra o que entrou, o que saiu e a margem de cada obra. Sem montar planilha.</p></div></li>
        </ol>
      </div>
    </section>

    <section class="section section-dark" id="recursos" aria-labelledby="recursos-title">
      <div class="wrap">
        <p class="kicker">O que o Obra na Mão faz</p>
        <h2 id="recursos-title">Tudo que acontece na obra, registrado e ligado.</h2>
        <p class="section-lead">O RDO, o estoque, a medição e o financeiro usam a mesma obra, a mesma etapa e a mesma equipe. Você lança uma vez e a informação aparece onde precisa.</p>
        <div class="showcase" id="telas">${showcase.map(([k, tag, t, d, bullets], i) => `<article class="show${i % 2 ? ' show-rev' : ''}">
          <div class="show-copy"><p class="tag">${esc(tag)}</p><h3>${esc(t)}</h3><p>${esc(d)}</p><ul class="checks">${bullets.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
          <figure class="show-shot">${k === 'painel' ? GRAFICO : `<div class="frame"><span></span><span></span><span></span></div><img src="${MEDIA}/${k}-zoom.webp" loading="lazy" decoding="async" alt="${esc(t)}: tela real do Obra na Mão.">`}</figure>
        </article>`).join('')}</div>
        <p class="note">Telas reais do aplicativo e gráfico, com dados de demonstração.</p>
      </div>
    </section>

    <section class="section section-soft" aria-labelledby="prova-title">
      <div class="wrap proof">
        <div class="founder">
          <p class="kicker">Por que ele existe</p>
          <h2 id="prova-title">Não nasceu numa agência. Nasceu no canteiro.</h2>
          <p>Eu toco uma empresa de instalações hidráulicas em Ribeirão Preto. O RDO vivia no WhatsApp, o material sumia entre uma obra e outra, e eu só sabia se a obra tinha dado lucro quando ela acabava.</p>
          <p>Testei sistema de obra grande, caro e cheio de tela que ninguém da equipe usava. Então fiz o meu. O Obra na Mão roda na minha empresa todo dia, e cada atualização sai de um problema real, meu ou de cliente.</p>
          <p class="sign">Victor Almeida · ArtiSys</p>
        </div>
        <blockquote class="quote"><p>“Muito bom, fácil, rápido e objetivo.”</p><footer>Cliente do Obra na Mão</footer></blockquote>
      </div>
    </section>

    <section class="section section-navy2" aria-labelledby="como-title">
      <div class="wrap">
        <p class="kicker">Como começar</p>
        <h2 id="como-title">Da compra ao uso em quatro passos.</h2>
        <ol class="steps">
          <li><strong>Compre</strong><span>Licença anual de ${esc(product.priceLabel)}.</span></li>
          <li><strong>Receba o acesso</strong><span>${COMPRA_PELO_WHATSAPP ? 'Pagamento confirmado, a gente envia a licença e o link de download.' : 'Licença e link de download chegam no seu e-mail.'}</span></li>
          <li><strong>Cadastre ou importe</strong><span>Empresa, obras e materiais, à mão ou por planilha.</span></li>
          <li><strong>Use no dia a dia</strong><span>RDO, estoque e financeiro alimentando o mesmo painel.</span></li>
        </ol>
      </div>
    </section>

    <section class="section section-dark" id="preco" aria-labelledby="preco-title">
      <div class="wrap price-card">
        <div>
          <p class="kicker">Preço</p>
          <h2 id="preco-title">${esc(product.priceLabel)} <small>por ano · menos de R$ 25 por mês</small></h2>
          <ul class="checks"><li>RDO, estoque, compras e medições</li><li>Financeiro, fluxo de caixa e DRE por obra</li><li>Várias obras e empresas</li><li>Importação de planilhas e relatórios em PDF</li></ul>
          <p>Acesso web e celular à parte: R$ 170 por mês ou R$ 1.499 por ano, em até 6x.</p>
        </div>
        <div class="price-actions">${buy('Comprar Obra na Mão', 'final')}${renderSalesLinks(product, 'final', { button: 'btn btn-ghost', text: 'btn btn-whatsapp' })}</div>
      </div>
    </section>

    <section class="section section-soft" id="duvidas" aria-labelledby="faq-title">
      <div class="wrap narrow">
        <p class="kicker">Perguntas frequentes</p>
        <h2 id="faq-title">Antes de comprar.</h2>
        <div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
      </div>
    </section>

    <section class="section" aria-labelledby="guia-title">
      <div class="wrap narrow">
        <h2 id="guia-title">Guia gratuito para controlar a obra</h2>
        <ul class="checks"><li><a href="/obras/modelo-de-rdo/">Modelo de RDO em Excel e PDF</a></li><li><a href="/obras/como-preencher-rdo/">Como preencher o RDO</a></li><li><a href="/obras/controle-de-material/">Controle de material e perda</a></li><li><a href="/obras/medicao-de-obra/">Medição com retenção</a></li><li><a href="/obras/lucro-da-obra/">Como saber se a obra dá lucro</a></li></ul>
      </div>
    </section>
  </main>
  <footer class="footer"><div class="wrap footer-inner"><span>Obra na Mão · ArtiSys</span><a href="/obras/">Guia de obras</a><a href="/outros-sistemas/">Todos os sistemas</a><a href="/">Página inicial</a></div></footer>
</body>
</html>
`;
}
