/** Página inicial: o ramo escolhido troca o painel e já preenche o pedido de contato. */
const abas = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"][data-ramo]')];
const form = document.querySelector<HTMLFormElement>('#contato-form');
const enviar = document.querySelector<HTMLAnchorElement>('#contato-enviar');
let pronta = false;
const campo = (nome: string) => form?.elements.namedItem(nome) as HTMLInputElement | HTMLSelectElement | null;

const calmo = matchMedia('(prefers-reduced-motion: reduce)');
const VAI = 'cubic-bezier(.65,0,.3,1)', SAI = 'cubic-bezier(.2,.8,.2,1)';

/** A cor do ramo nasce no botão tocado e toma o painel; o painel antigo fica por baixo até o fim. */
function crescer(saindo: HTMLElement, aba: HTMLElement, novo: HTMLElement) {
  document.querySelectorAll('.ramo-saindo').forEach(x => x.remove());
  saindo.classList.add('ramo-saindo');
  saindo.inert = true;
  saindo.setAttribute('aria-hidden', 'true');
  [saindo, ...saindo.querySelectorAll('[id],[data-mov]')].forEach(x => { x.removeAttribute('id'); x.removeAttribute('data-mov'); });
  saindo.style.position = 'absolute';
  saindo.style.top = `${novo.offsetTop}px`;
  saindo.style.height = `${novo.offsetHeight}px`;
  novo.before(saindo);
  novo.style.position = 'relative';
  const botao = aba.getBoundingClientRect(), painel = novo.getBoundingClientRect();
  const x = botao.left + botao.width / 2 - painel.left, y = botao.bottom - painel.top;
  const raio = Math.hypot(painel.width, painel.height - y);
  novo.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${raio}px at ${x}px ${y}px)` }], { duration: 760, easing: VAI })
    .finished.catch(() => {}).then(() => { saindo.remove(); novo.style.position = ''; });
  novo.querySelector('h2')?.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: 220, easing: SAI, fill: 'backwards' });
  novo.querySelector('.ramo-tela>*,.ramo-pedidos')?.animate([{ transform: 'translateY(38%)' }, { transform: 'none' }], { duration: 760, delay: 180, easing: SAI, fill: 'backwards' });
}

function escolher(ramo: string, foco = false) {
  const escolhida = abas.find(aba => aba.dataset.ramo === ramo);
  if (!escolhida) return;
  const anterior = abas.find(aba => aba.getAttribute('aria-selected') === 'true');
  const animar = pronta && !calmo.matches && anterior && anterior !== escolhida;
  const saindo = animar ? document.getElementById(`painel-${anterior.dataset.ramo}`)!.cloneNode(true) as HTMLElement : null;
  for (const aba of abas) {
    const ativa = aba.dataset.ramo === ramo;
    aba.setAttribute('aria-selected', String(ativa));
    aba.tabIndex = ativa ? 0 : -1;
    document.getElementById(`painel-${aba.dataset.ramo}`)!.hidden = !ativa;
    if (ativa && foco) aba.focus();
  }
  // A faixa escura é do ramo: ordem de serviço só na loja, corpo em 3D só na clínica.
  let faixa = '';
  for (const secao of document.querySelectorAll<HTMLElement>('[data-so-ramo]')) {
    secao.hidden = secao.dataset.soRamo !== ramo;
    if (!secao.hidden) faixa = secao.id;
  }
  document.querySelector('#ver-funcionando')?.setAttribute('href', `#${faixa || 'ramos'}`);
  const seletor = campo('ramo');
  if (seletor) seletor.value = ramo;
  montarMensagem();
  if (saindo) crescer(saindo, escolhida, document.getElementById(`painel-${ramo}`)!);
}

function montarMensagem() {
  const seletor = campo('ramo') as HTMLSelectElement | null;
  if (!enviar || !seletor) return;
  const texto = [
    'Olá, vim pelo site da ArtiSys.',
    `Ramo: ${seletor.selectedOptions[0]?.text ?? ''}`,
    `O que mais toma tempo: ${campo('problema')?.value.trim() || '(vou explicar por aqui)'}`,
    `Nome e empresa: ${campo('nome')?.value.trim() || '(a informar)'}`,
  ].join('\n');
  enviar.href = `https://wa.me/5516982338805?text=${encodeURIComponent(texto)}`;
  // O whatsapp-attribution.js acrescenta a origem de novo no clique.
  delete enviar.dataset.waPrepared;
}

abas.forEach((aba, i) => {
  aba.addEventListener('click', () => escolher(aba.dataset.ramo!));
  aba.addEventListener('keydown', evento => {
    const destino = evento.key === 'ArrowRight' ? (i + 1) % abas.length
      : evento.key === 'ArrowLeft' ? (i + abas.length - 1) % abas.length
      : evento.key === 'Home' ? 0 : evento.key === 'End' ? abas.length - 1 : -1;
    if (destino < 0) return;
    evento.preventDefault();
    escolher(abas[destino].dataset.ramo!, true);
  });
});
form?.addEventListener('input', montarMensagem);
form?.addEventListener('submit', evento => { evento.preventDefault(); enviar?.click(); });

// /?ramo=loja abre direto no ramo, para usar em anúncio, vídeo ou mensagem.
// /#rua e /#corpo também abrem o ramo dono da faixa.
const daFaixa = document.querySelector<HTMLElement>('[data-so-ramo]' + (/^#(rua|corpo)$/.test(location.hash) ? location.hash : ':not(*)'));
escolher(daFaixa?.dataset.soRamo ?? new URLSearchParams(location.search).get('ramo') ?? 'obra');
daFaixa?.scrollIntoView();
pronta = true;

// As telas dos outros ramos só carregam depois da página pronta, para a troca ser imediata.
addEventListener('load', () => setTimeout(() => {
  document.querySelectorAll<HTMLImageElement>('.ramo-tela img[loading="lazy"]').forEach(img => { img.loading = 'eager'; });
}, 800));

/** Equipe andando no mapa: cada um percorre a rua e para onde a tela do sistema mostra. */
const mapa = document.querySelector<HTMLElement>('.mapa-vivo');
if (mapa && !calmo.matches && 'IntersectionObserver' in window) {
  const rotas = [...mapa.querySelectorAll('path')], selos = [...mapa.querySelectorAll('g')];
  let vez = 0;
  const andar = () => {
    const minha = ++vez, inicio = performance.now(), tamanhos = rotas.map(r => r.getTotalLength());
    const quadro = (agora: number) => {
      if (minha !== vez) return;
      const f = Math.min(1, Math.max(0, (agora - inicio - 350) / 6500));
      rotas.forEach((rota, k) => {
        const v = Math.min(1, Math.max(0, f * 1.16 - k * .08)), a = v * v * (3 - 2 * v);
        const p = rota.getPointAtLength(tamanhos[k] * a);
        rota.style.opacity = a > .004 ? '.85' : '0';
        rota.style.strokeDasharray = `${tamanhos[k] * a} ${tamanhos[k] + 9}`;
        selos[k].setAttribute('transform', `translate(${p.x} ${p.y})`);
      });
      if (f < 1) requestAnimationFrame(quadro);
    };
    requestAnimationFrame(quadro);
  };
  new IntersectionObserver(([x]) => { if (x.isIntersecting) andar(); }, { threshold: .35 }).observe(mapa);
}

/** Corpo em 3D: gira enquanto está na tela e acende os pontos do lado que aparece. */
const corpo = document.querySelector<HTMLElement>('#corpo'), giro = document.querySelector<HTMLVideoElement>('#corpo-video');
if (corpo && giro && !calmo.matches && 'IntersectionObserver' in window) {
  const pontos = [...corpo.querySelectorAll<HTMLElement>('[data-lado]')];
  const VOLTA = 126 / 24;
  let vez = 0;
  const acender = () => {
    // Mesma curva usada na gravação da volta.
    const t = Math.min(1, giro.currentTime / VOLTA), e = t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    const lado = Math.cos((.55 * t + .45 * e) * 2 * Math.PI) >= 0 ? 'frente' : 'costas';
    pontos.forEach(p => p.classList.toggle('a-vista', p.dataset.lado === lado));
  };
  giro.addEventListener('playing', () => {
    const minha = ++vez;
    corpo.classList.add('girando');
    const seguir = () => { if (minha !== vez || giro.paused) return; acender(); requestAnimationFrame(seguir); };
    seguir();
  });
  // O servidor não entrega vídeo em partes e o iPhone exige isso; por isso o arquivo desce inteiro antes de tocar.
  let arquivo: Promise<void> | undefined;
  const baixar = () => arquivo ??= fetch(giro.dataset.video!).then(async r => {
    if (!r.ok) throw new Error(String(r.status));
    giro.src = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'video/mp4' }));
  });
  let naTela = false;
  new IntersectionObserver(([x], perto) => { if (x.isIntersecting) { perto.disconnect(); baixar().catch(() => {}); } }, { rootMargin: '600px' }).observe(giro);
  new IntersectionObserver(([x]) => {
    naTela = x.isIntersecting;
    // No modo de pouca energia o iPhone não deixa tocar sozinho: fica a imagem parada, com tudo legível.
    if (naTela) baixar().then(() => naTela ? giro.play() : undefined).catch(() => {}); else giro.pause();
  }, { threshold: .25 }).observe(giro);
}

/** O caminho da ordem de serviço: o ponto acompanha a rolagem e acende cada tela ao chegar. */
const caminho = document.querySelector<HTMLElement>('#caminho');
if (caminho) {
  const telas = [...caminho.querySelectorAll<HTMLElement>('figure')], trilho = caminho.querySelector<HTMLElement>('.trilho')!;
  const [fio, ponto] = trilho.children as unknown as HTMLElement[];
  let centros: number[] = [], altura = 1, pedido = 0;
  const seguir = () => {
    pedido = 0;
    if (!caminho.offsetHeight) return;
    const bruto = innerHeight * .64 - trilho.getBoundingClientRect().top;
    const andado = Math.min(altura, Math.max(0, bruto));
    fio.style.transform = `scaleY(${andado / altura})`;
    ponto.style.transform = `translateY(${andado}px)`;
    telas.forEach((tela, k) => { if (bruto >= tela.offsetTop - centros[0]) tela.classList.add('acesa'); });
  };
  const medir = () => {
    if (!caminho.offsetHeight) return;
    centros = telas.map(tela => tela.offsetTop + tela.offsetHeight / 2);
    altura = centros[centros.length - 1] - centros[0];
    trilho.style.setProperty('--ini', `${centros[0]}px`);
    trilho.style.setProperty('--alt', `${altura}px`);
    if (!calmo.matches) seguir();
  };
  if (!calmo.matches) {
    caminho.classList.add('viva');
    addEventListener('scroll', () => { pedido ||= requestAnimationFrame(seguir); }, { passive: true });
  }
  new ResizeObserver(medir).observe(caminho);
  medir();
}
