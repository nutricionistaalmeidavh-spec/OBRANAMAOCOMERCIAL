// Página do PDV com ordem de serviço e rastreio da equipe. Gerada por generate-product-pages.mjs.
// Telas de /images/home/, as mesmas da inicial: sistema real, com empresas e pessoas fictícias.
import { whatsappHref } from './sales-links.mjs';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const passos = [
  ['No balcão', 'A loja abre a ordem', 'Orçamento, sinal pago e peças reservadas, direto no caixa.'],
  ['No escritório', 'Você agenda o técnico', 'Escolha a pessoa, o dia e a hora. O sistema avisa quando dois horários se cruzam.'],
  ['Na rua', 'O técnico atende', 'Avisa que saiu, registra a chegada, tira fotos e colhe a assinatura no celular.'],
  ['No caixa', 'A loja cobra', 'As peças usadas voltam para a ordem, e você vê quanto sobrou naquele serviço.'],
];

const telas = [
  ['ordem', 760, 668, 'Ordem de serviço', 'O orçamento já nasce no caixa.', 'Cada ordem mostra a situação, o técnico, a data e o valor. Você busca pelo cliente, pelo técnico ou pelo número.', ['Sinal pago e peças reservadas', 'Garantias e visitas de contrato', 'Orçamento autorizado vira agenda'], 'Lista de ordens de serviço no caixa, com situação, técnico e valor'],
  ['loja-1440', 1440, 900, 'Rastreio da equipe', 'Saiba quem está em serviço agora.', 'A posição vem do celular de cada pessoa e só é gravada no horário de expediente que você definir.', ['Trajeto do dia e quilometragem aproximada', 'Aviso de "sem sinal" quando o celular para de enviar', 'Pausa para almoço ou assunto pessoal'], 'Tela do mapa com a lista de quatro técnicos ao vivo e a hora do último sinal'],
  ['tecnico', 390, 900, 'Celular do técnico', 'Sem internet, o atendimento continua.', 'O técnico segue a lista de conferência, tira as fotos e colhe a assinatura. O que ficou no celular é enviado quando a conexão volta, com o app aberto.', ['Endereço e telefone do cliente à mão', 'Peças usadas, sobras e trocas', 'Pedido de ordem nova para a loja'], 'Atendimento no celular do técnico, com percurso, endereço e lista de conferência'],
  ['lucro', 1376, 590, 'Resultado', 'O lucro aparece ordem por ordem.', 'Valor cobrado, custo das peças e comissão lado a lado. Taxas, impostos e despesas fixas entram na DRE.', ['Comissão do técnico e do vendedor', 'Vendas, caixa e estoque no celular do dono', 'Desconto aprovado ou recusado de onde você estiver'], 'Lucro de cada ordem de serviço, com valor, custo e comissão'],
];

const ramos = [
  ['Câmeras e segurança', 'Instalação, manutenção e visita de contrato, com conferência de imagem e gravação.'],
  ['Informática', 'Equipamento que entra na loja, vai para a bancada ou recebe visita.'],
  ['Elétrica', 'Material previsto, o que foi usado e o que sobrou de cada serviço.'],
  ['Climatização', 'Instalação, limpeza e manutenção, com fotos de antes e depois.'],
  ['Energia solar', 'Visita técnica, instalação e entrega assinada pelo cliente.'],
  ['Fretes', 'Coleta, transporte e entrega, com placa, carga e nome de quem recebeu.'],
];

export const faqPdvFrotaRastreio = [
  ['Preciso instalar rastreador no carro?', 'Não. O rastreio usa o celular de cada pessoa, com um aplicativo gratuito de localização. Por isso o mapa mostra a equipe, e não o motor ou a ignição do veículo.'],
  ['O sistema acompanha o funcionário fora do horário?', 'Não. Você define os dias e o horário, e fora deles a posição é descartada. A exceção é a hora extra que a própria pessoa inicia. Ela também pode pausar o rastreio.'],
  ['Preciso avisar a equipe sobre a localização?', 'Sim. O sistema gera um termo em PDF para cada pessoa assinar. O texto é um modelo: peça para seu advogado ou contador revisar.'],
  ['E se o técnico ficar sem internet?', 'Ele continua o atendimento. Fotos, assinatura e lista de conferência ficam no celular e são enviadas quando a conexão volta, com o app aberto.'],
  ['Em que aparelho funciona?', 'O caixa fica no computador da loja, com Windows. O escritório e a equipe entram pelo navegador, no computador ou no celular.'],
  ['Dá para usar com a minha marca?', 'Sim. Nome, cores, tipos de serviço e campos da ordem são ajustados pela ArtiSys antes da entrega.'],
  ['Já tenho uma lista de clientes. Preciso digitar tudo?', 'Não. Os clientes podem ser importados por planilha, e você confere antes de gravar.'],
  ['Quanto custa?', 'Depende do que a sua loja precisa e de como será a instalação. Conte a rotina pelo WhatsApp e receba a proposta por escrito.'],
];

export function renderPdvFrotaRastreioPage(product, { headTags }) {
  const zap = (posicao, texto, classe = 'btn btn-primary') => `<a class="${classe}" data-wa-cta="duvida-${posicao}" href="${esc(whatsappHref(product.name, true).replace(encodeURIComponent('tenho uma dúvida'), encodeURIComponent('quero ver como fica na minha empresa')))}" target="_blank" rel="noopener noreferrer">${texto}</a>`;
  const proposta = `<a class="btn btn-ghost" data-product-cta href="${esc(product.ctaHref)}">${esc(product.ctaLabel)}</a>`;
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
  <link rel="stylesheet" href="/sistemas/obra-na-mao-media/obra-na-mao.css">
  <link rel="stylesheet" href="/sistemas/pdv-frota-rastreio.css">
</head>
<body class="loja-rua">
  <a class="skip-link" href="#conteudo">Ir para o conteúdo</a>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand marca" href="/" aria-label="ArtiSys, página inicial"><img src="/images/home/logo.webp" width="38" height="38" alt="">ArtiSys</a>
      <nav class="topnav" aria-label="Seções"><a href="#caminho">Como funciona</a><a href="#telas">Telas</a><a href="#ramos">Ramos</a><a href="#duvidas">Dúvidas</a></nav>
      ${proposta}
    </div>
  </header>
  <main id="conteudo">
    <section class="hero" aria-labelledby="product-title">
      <div class="wrap hero-grid">
        <div class="hero-copy">
          <p class="eyebrow">Para loja com equipe na rua</p>
          <h1 id="product-title">PDV com ordem de serviço e rastreio da equipe</h1>
          <p class="lead">A loja vende e abre a ordem no caixa. O técnico atende pelo celular. Você vê no mapa quem está na rua e quanto cada serviço deixou.</p>
          <div class="hero-actions">${zap('topo', 'Conversar no WhatsApp')}<a class="btn btn-ghost" href="#telas">Ver as telas</a></div>
          <ul class="hero-points"><li>Caixa, estoque e ordem de serviço juntos</li><li>Rastreio pelo celular, sem aparelho no carro</li><li>Atendimento registrado mesmo sem internet</li></ul>
        </div>
        <figure class="hero-shot">
          <img src="/images/home/equipe.webp" width="1135" height="770" alt="Mapa de Ribeirão Preto com quatro técnicos ao vivo" fetchpriority="high" decoding="async">
          <figcaption>Tela real do sistema, com pessoas fictícias</figcaption>
        </figure>
      </div>
    </section>

    <section class="band" id="caminho" aria-labelledby="caminho-title">
      <div class="wrap">
        <h2 id="caminho-title">Uma ordem de serviço, do balcão à porta do cliente</h2>
        <ol class="day">${passos.map(([onde, titulo, texto]) => `<li><time>${esc(onde)}</time><div><h3>${esc(titulo)}</h3><p>${esc(texto)}</p></div></li>`).join('')}</ol>
      </div>
    </section>

    <section class="section section-dark" id="telas" aria-labelledby="telas-title">
      <div class="wrap">
        <h2 id="telas-title">A loja e a rua no mesmo sistema</h2>
        <p class="section-lead">O que o técnico faz no celular chega ao caixa. Ninguém digita a mesma coisa duas vezes.</p>
        <div class="showcase">${telas.map(([img, w, h, tag, titulo, texto, itens, alt], i) => `<article class="show${i % 2 ? ' show-rev' : ''}">
          <div class="show-copy"><p class="tag">${esc(tag)}</p><h3>${esc(titulo)}</h3><p>${esc(texto)}</p><ul class="checks">${itens.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
          <figure class="show-shot tela-${img}"><img src="/images/home/${img}.webp" width="${w}" height="${h}" loading="lazy" decoding="async" alt="${esc(alt)}"></figure>
        </article>`).join('')}</div>
        <p class="note">Telas reais do sistema, com empresas e pessoas fictícias.</p>
      </div>
    </section>

    <section class="section" id="ramos" aria-labelledby="ramos-title">
      <div class="wrap">
        <h2 id="ramos-title">Já vem com os campos do seu ramo</h2>
        <dl class="ramos-rua">${ramos.map(([nome, texto]) => `<div><dt>${esc(nome)}</dt><dd>${esc(texto)}</dd></div>`).join('')}</dl>
        <p class="section-lead">Seu ramo não está aqui? Os campos da ordem mudam conforme a sua rotina.</p>
      </div>
    </section>

    <section class="section section-soft" id="duvidas" aria-labelledby="faq-title">
      <div class="wrap narrow">
        <h2 id="faq-title">Perguntas de quem tem equipe na rua</h2>
        <div class="faq">${faqPdvFrotaRastreio.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
      </div>
    </section>

    <section class="section section-dark" aria-labelledby="final-title">
      <div class="wrap price-card">
        <div><h2 id="final-title">Conte como a sua equipe trabalha hoje</h2><p class="section-lead">Você fala com quem desenvolve o sistema e recebe a proposta por escrito.</p></div>
        <div class="price-actions">${zap('final', 'Conversar no WhatsApp')}${proposta}<a class="so-caixa" href="/sistemas/pdv-artisys/">Só preciso do caixa</a></div>
      </div>
    </section>
  </main>
  <footer class="footer"><div class="wrap footer-inner"><span>ArtiSys · Ribeirão Preto, SP</span><a href="/outros-sistemas/">Outros sistemas</a><a href="/">Página inicial</a></div></footer>
</body>
</html>
`;
}
