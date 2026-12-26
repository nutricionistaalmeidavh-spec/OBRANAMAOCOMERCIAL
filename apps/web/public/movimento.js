/* Movimento das páginas públicas da ArtiSys. Fica no <head>, sem defer, para a abertura começar
   junto com a primeira pintura. Se este arquivo falhar, a página aparece pronta, só que parada. */
(() => {
  'use strict';
  const raiz = document.documentElement;
  const calmo = matchMedia('(prefers-reduced-motion: reduce)');
  const SAI = 'cubic-bezier(.2,.8,.2,1)', VAI = 'cubic-bezier(.65,0,.3,1)';
  const parado = () => calmo.matches || typeof Element.prototype.animate !== 'function';
  const mover = (el, de, ate, duration, delay = 0, easing = SAI) =>
    el.animate([de, ate], { duration, delay, easing, fill: 'backwards' });
  const visivel = el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
  };

  /* 1. Abertura: o título sobe palavra por palavra e a folha de estilo cuida do resto. */
  function abrirTitulo(h1) {
    const original = [...h1.childNodes].map(no => no.cloneNode(true));
    const textos = [];
    const busca = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
    while (busca.nextNode()) textos.push(busca.currentNode);
    const palavras = [];
    for (const texto of textos) {
      const partes = document.createDocumentFragment();
      for (const pedaco of texto.data.split(/(\s+)/)) {
        if (!pedaco.trim()) { partes.append(pedaco); continue; }
        const fora = document.createElement('span'), dentro = document.createElement('span');
        fora.className = 'mv-p';
        dentro.textContent = pedaco;
        fora.append(dentro);
        partes.append(fora);
        palavras.push(dentro);
      }
      texto.replaceWith(partes);
    }
    const passo = Math.min(55, 480 / palavras.length);
    const fim = palavras.map((p, i) => mover(p, { transform: 'translateY(118%)' }, { transform: 'none' }, 640, 90 + i * passo).finished);
    Promise.allSettled(fim).then(() => h1.replaceChildren(...original));
  }

  if (!parado()) {
    raiz.classList.add('mv-abre');
    let aberto = false;
    const observar = new MutationObserver(procurar);
    function procurar() {
      const h1 = document.querySelector('main h1');
      // Só mexe quando o título já chegou inteiro.
      if (aberto || !h1 || (!h1.nextSibling && document.readyState === 'loading')) return;
      aberto = true;
      observar.disconnect();
      abrirTitulo(h1);
    }
    observar.observe(raiz, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => { procurar(); setTimeout(() => raiz.classList.remove('mv-abre'), 1700); }, { once: true });
  }

  /* 2. Passagem entre páginas: a imagem do sistema tocado vira o topo da página seguinte. */
  const TELA = '.ramo:not([hidden])>.ramo-tela img,.hero-shot img,.hero-media img,.hero-showcase img,.hero-tela img,.finance-hero-screenshot img,.desktop-window img';
  const PAINEL = '.abertura .ramo:not([hidden])';
  // No celular a tela do sistema fica abaixo da dobra: aí quem recebe a imagem é o painel do topo.
  const topo = () => [...document.querySelectorAll(TELA), ...document.querySelectorAll('.hero>.hero-grid,.hero>.hero-inner,.hero-painel,.product-hero')].find(visivel);
  let tocado = null;
  document.addEventListener('click', e => { tocado = e.target.closest?.('a[href]') ?? null; }, true);
  const caminho = u => new URL(u, location.href).pathname.replace(/\/$/, '');
  const imagemDo = link => link.querySelector('img') ?? link.closest('article,li,.card,.ramo')?.querySelector('img');
  // Se a outra página não participa da passagem, o navegador só troca normalmente, sem erro.
  for (const nome of ['pageswap', 'pagereveal']) addEventListener(nome, ({ viewTransition: t }) => {
    if (t) for (const p of [t.ready, t.finished, t.updateCallbackDone]) p?.catch(() => {});
  });
  const nomear = (transicao, pares) => {
    const usados = pares.filter(([el]) => el && visivel(el));
    for (const [el, nome] of usados) el.style.viewTransitionName = nome;
    transicao.finished.catch(() => {}).then(() => { for (const [el] of usados) el.style.viewTransitionName = ''; });
  };
  addEventListener('pageswap', e => {
    const destino = e.activation?.entry?.url;
    if (!e.viewTransition || !destino) return;
    const link = tocado && caminho(tocado.href) === caminho(destino) ? tocado : null;
    const bloco = link?.matches('.ramos-lista .ramo') ? link : null;
    nomear(e.viewTransition, bloco ? [[bloco, 'mv-painel']] : [[link ? imagemDo(link) : topo(), 'mv-tela']]);
  });
  addEventListener('pagereveal', e => {
    if (!e.viewTransition) return;
    raiz.classList.add('mv-veio');
    const origem = window.navigation?.activation?.from?.url;
    const volta = origem && [...document.querySelectorAll('main a[href]')].find(a => caminho(a.href) === caminho(origem) && imagemDo(a) && visivel(imagemDo(a)));
    nomear(e.viewTransition, new URLSearchParams(location.search).has('ramo')
      ? [[document.querySelector(PAINEL), 'mv-painel']]
      : [[volta ? imagemDo(volta) : topo(), 'mv-tela']]);
  });

  /* 3. Botão de WhatsApp: confirma o toque e segura o segundo toque de quem achou que não abriu. */
  document.addEventListener('click', e => {
    const botao = e.target.closest?.('a[href*="wa.me/"],a[href*="api.whatsapp.com/"]');
    if (!botao) return;
    if (botao.querySelector('.mv-aviso')) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    const { width, height } = botao.getBoundingClientRect();
    if (width < 150 || height < 40 || parado()) return;
    const fundo = getComputedStyle(botao).backgroundColor;
    const claro = /^rgba\(.*, 0\)$|^rgb\(2[3-5]\d, 2[3-5]\d/.test(fundo);
    const aviso = document.createElement('span');
    aviso.className = 'mv-aviso';
    aviso.setAttribute('aria-hidden', 'true');
    aviso.style.cssText = `background:${claro ? '#0a1734' : fundo};color:#fff`;
    aviso.innerHTML = `<svg viewBox="0 0 24 24"><path pathLength="1" d="M5 12.5l4.8 4.8L19.5 7"/></svg>${width < 230 ? 'Abrindo' : 'Abrindo a conversa'}`;
    // Depois dos outros cliques da página, para não mexer no que eles leem do botão.
    queueMicrotask(() => {
      botao.classList.add('mv-botao');
      botao.append(aviso);
      botao.animate([{ transform: 'none' }, { transform: 'scale(.95)', offset: .35 }, { transform: 'none' }], { duration: 320, easing: SAI });
      mover(aviso, { transform: 'translateY(101%)' }, { transform: 'none' }, 300, 0, VAI);
      mover(aviso.querySelector('path'), { strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }, 420, 240);
      aviso.animate([{ transform: 'none' }, { transform: 'translateY(101%)' }], { duration: 300, delay: 1900, easing: VAI })
        .finished.catch(() => {}).then(() => { aviso.remove(); botao.classList.remove('mv-botao'); });
    });
  }, true);

  /* Peças que tocam uma vez, quando aparecem na tela. */
  const reais = v => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
  const correr = (ms, quadro) => {
    const inicio = performance.now();
    const passo = agora => {
      const f = Math.min(1, Math.max(0, (agora - inicio) / ms));
      quadro(f);
      if (f < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  };
  const PECAS = {
    // As linhas correm mês a mês e os números mostram o valor do mês em que a linha está.
    grafico(el) {
      const series = [...el.querySelectorAll('[data-serie]')].map(n => ({ n, final: n.textContent, v: n.dataset.serie.split(',').map(Number) }));
      const curva = el.querySelector('.grafico-curvas');
      correr(2600, f => {
        const a = f * f * (3 - 2 * f), x = a * (series[0].v.length - 1), i = Math.min(series[0].v.length - 2, Math.floor(x));
        curva.style.clipPath = f < 1 ? `inset(-10px ${(1 - a) * 100}% -10px -10px)` : '';
        for (const s of series) s.n.textContent = f < 1 ? reais(1000 * (s.v[i] + (s.v[i + 1] - s.v[i]) * (x - i))) : s.final;
      });
    },
    degraus(el) {
      [...el.children].forEach((d, i) => {
        d.querySelector('i').animate([{ transform: `scaleY(0)`, transformOrigin: `50% ${d.dataset.pe}` }, { transform: 'none', transformOrigin: `50% ${d.dataset.pe}` }], { duration: 700, delay: i * 520, easing: VAI, fill: 'backwards' });
        mover(d.querySelector('b'), { opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }, 400, i * 520 + 320);
      });
    },
    prato(el) {
      const linhas = [...el.querySelectorAll('dl>div')].map(d => ({ n: d.querySelector('dd'), b: d.querySelector('i'), v: d.dataset.soma.split(',').map(Number), max: +d.dataset.max, u: d.dataset.unidade }));
      const somar = k => linhas.forEach(l => {
        l.n.textContent = `${l.v[k].toLocaleString('pt-BR')} ${l.u}`;
        l.b.style.setProperty('--v', l.v[k] / l.max);
      });
      somar(0);
      el.querySelectorAll('li').forEach((li, k) => {
        mover(li, { opacity: 0, transform: 'translateX(-36px)' }, { opacity: 1, transform: 'none' }, 450, 250 + k * 850);
        setTimeout(() => somar(k + 1), 480 + k * 850);
      });
    },
    // Um atendimento do começo ao fim: a linha desce, cada etapa acende e o contador do dia sobe.
    fila(el) {
      const etapas = [...el.querySelectorAll('li')], total = el.querySelector('dd'), fim = total.textContent;
      total.textContent = total.dataset.de;
      etapas.forEach((li, k) => {
        const t = 300 + k * 750;
        mover(li, { opacity: .3 }, { opacity: 1 }, 360, t);
        for (const x of li.children) mover(x, { transform: 'translateX(22px)' }, { transform: 'none' }, 460, t);
        li.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { pseudoElement: '::before', duration: 420, delay: t - 380, easing: VAI, fill: 'backwards' });
        li.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.25)', offset: .6 }, { transform: 'none' }], { pseudoElement: '::after', duration: 460, delay: t, easing: SAI, fill: 'backwards' });
      });
      setTimeout(() => {
        total.textContent = fim;
        total.animate([{ transform: 'none' }, { transform: 'scale(1.35)', offset: .4 }, { transform: 'none' }], { duration: 480, easing: SAI });
      }, 300 + etapas.length * 750);
    },
    // Cada produto passa no caixa e o total acompanha; no fim entra o pagamento.
    cupom(el) {
      const itens = [...el.querySelectorAll('li')], total = el.querySelector('dd'), fim = total.textContent, pago = el.querySelector('.pago');
      const dinheiro = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      let soma = 0;
      total.textContent = dinheiro(0);
      itens.forEach((li, k) => {
        const t = 300 + k * 620;
        mover(li, { opacity: 0, transform: 'translateY(-22px)' }, { opacity: 1, transform: 'none' }, 420, t);
        setTimeout(() => {
          const de = soma; soma += +li.dataset.valor; const ate = soma;
          correr(320, f => { total.textContent = k === itens.length - 1 && f === 1 ? fim : dinheiro(de + (ate - de) * f); });
        }, t + 120);
      });
      mover(pago, { opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }, 460, 420 + itens.length * 620);
    },
    // As placas caem uma a uma; a laranja está fora do lugar, encaixa e vira aço.
    placas(el) {
      const placas = [...el.querySelectorAll('.placa')], solta = el.querySelector('.solta'), alerta = el.querySelector('.alerta');
      placas.filter(p => p !== solta).forEach((p, i) => mover(p, { opacity: 0, transform: 'translateY(-90px)' }, { opacity: 1, transform: 'none' }, 620, i * 110));
      const fora = 'translate(64px,-6px)';
      solta.animate([{ opacity: 0, transform: 'translate(150px,-40px)', easing: SAI }, { opacity: 1, transform: fora, offset: .3 }, { opacity: 1, transform: fora, offset: .72, easing: VAI }, { opacity: 1, transform: 'none' }], { duration: 2900, delay: 420, fill: 'backwards' });
      alerta.animate([{ opacity: 1 }, { opacity: 1, offset: .9 }, { opacity: 0 }], { duration: 3300, delay: 420, fill: 'backwards' });
      setTimeout(() => placas.forEach((p, i) => p.animate([{ transform: 'none' }, { transform: `translateY(${(4 - i) * -1.5 + 5}px)`, offset: .4 }, { transform: 'none' }], { duration: 420, easing: SAI })), 3260);
    },
    impressora(el) {
      const folha = el.querySelector('a');
      const y = p => `translateY(${-p}%)`;
      folha.animate([
        { transform: y(100) }, { transform: y(74), offset: .2 }, { transform: y(71), offset: .3 },
        { transform: y(40), offset: .54 }, { transform: y(36), offset: .66 }, { transform: 'none' }
      ], { duration: 2600, fill: 'backwards' });
      el.querySelectorAll('svg path').forEach((p, i) =>
        mover(p, { strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }, 900, 2700 + i * 700, VAI));
    }
  };
  /* Vídeo curto em repetição: toca só enquanto aparece. O servidor não entrega vídeo em partes e o iPhone
     exige isso; por isso o arquivo desce inteiro antes de tocar. */
  function girar(video) {
    let arquivo, naTela = false;
    const baixar = () => arquivo ??= fetch(video.dataset.video).then(async r => {
      if (!r.ok) throw new Error(String(r.status));
      video.src = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'video/mp4' }));
    });
    new IntersectionObserver(([x], perto) => { if (x.isIntersecting) { perto.disconnect(); baixar().catch(() => {}); } }, { rootMargin: '600px' }).observe(video);
    new IntersectionObserver(([x]) => {
      naTela = x.isIntersecting;
      // No modo de pouca energia o iPhone não deixa tocar sozinho: fica a imagem parada.
      if (naTela) baixar().then(() => naTela ? video.play() : undefined).catch(() => {}); else video.pause();
    }, { threshold: .25 }).observe(video);
  }
  document.addEventListener('DOMContentLoaded', () => {
    if (parado() || !('IntersectionObserver' in window)) return;
    const olho = new IntersectionObserver(entradas => {
      for (const { isIntersecting, target } of entradas) {
        if (!isIntersecting) continue;
        olho.unobserve(target);
        PECAS[target.dataset.mov]?.(target);
      }
    }, { rootMargin: '0px 0px -22% 0px', threshold: .12 });
    document.querySelectorAll('[data-mov]').forEach(el => olho.observe(el));
    document.querySelectorAll('video[data-video]').forEach(girar);
  });
})();
