/** Página inicial: o ramo escolhido troca o painel e já preenche o pedido de contato. */
const abas = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"][data-ramo]')];
const form = document.querySelector<HTMLFormElement>('#contato-form');
const enviar = document.querySelector<HTMLAnchorElement>('#contato-enviar');
// Saúde e Outro ramo abrem uma segunda escolha dentro do painel. Cada grupo lembra a última opção.
const grupos = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"][data-grupo]')];
const listaDe = (aba: HTMLElement) => aba.closest<HTMLElement>('.escolha');
const lembrada = new Map<string, string>();
const vistos = new Set<string>();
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

/** A marca escura desliza até a opção; na primeira abertura ela espia para o lado, para mostrar que há escolha. */
function marcar(lista: HTMLElement, opcao: HTMLElement, abrindo: boolean) {
  const marca = lista.querySelector<HTMLElement>('.polegar')!;
  marca.classList.toggle('ja', abrindo || !pronta);
  marca.style.width = `${opcao.offsetWidth}px`;
  marca.style.transform = `translateX(${opcao.offsetLeft}px)`;
  lista.scrollTo({ left: opcao.offsetLeft - (lista.clientWidth - opcao.offsetWidth) / 2, behavior: abrindo || !pronta || calmo.matches ? 'instant' : 'smooth' });
  if (!abrindo || !pronta || calmo.matches) return;
  lista.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 260, easing: SAI, fill: 'backwards' });
  if (vistos.has(lista.id)) return;
  vistos.add(lista.id);
  const x = opcao.offsetLeft, passo = opcao.nextElementSibling ? 26 : -26;
  marca.animate([{ transform: `translateX(${x}px)` }, { transform: `translateX(${x + passo}px)`, offset: .45 }, { transform: `translateX(${x}px)` }], { duration: 760, delay: 1000, easing: 'ease-in-out' });
}

function escolher(ramo: string, foco = false, origem?: HTMLElement) {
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
  const lista = listaDe(escolhida), grupo = lista?.id.replace('escolha-', '');
  if (grupo) lembrada.set(grupo, ramo);
  document.querySelector('#ramos')?.classList.toggle('com-escolha', !!lista);
  let abrindo = false;
  for (const topo of grupos) {
    const aberta = topo.dataset.grupo === grupo, sua = document.getElementById(`escolha-${topo.dataset.grupo}`)!;
    topo.setAttribute('aria-selected', String(aberta));
    topo.tabIndex = aberta ? 0 : -1;
    if (aberta && sua.hidden) abrindo = true;
    sua.hidden = !aberta;
  }
  if (lista) marcar(lista, escolhida, abrindo);
  // A faixa escura é do ramo: ordem de serviço na loja, paciente na clínica, corpo em 3D na nutrição.
  let faixa = '';
  for (const secao of document.querySelectorAll<HTMLElement>('[data-so-ramo]')) {
    secao.hidden = secao.dataset.soRamo !== ramo;
    if (!secao.hidden) faixa = secao.id;
  }
  document.querySelector('#ver-funcionando')?.setAttribute('href', `#${faixa || 'ramos'}`);
  const seletor = campo('ramo');
  if (seletor) seletor.value = ramo;
  montarMensagem();
  if (saindo) crescer(saindo, origem ?? escolhida, document.getElementById(`painel-${ramo}`)!);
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

const abrir = (aba: HTMLElement, foco = false) => {
  const grupo = aba.dataset.grupo;
  if (!grupo) return escolher(aba.dataset.ramo!, foco);
  const primeira = document.querySelector<HTMLElement>(`#escolha-${grupo} [data-ramo]`)!.dataset.ramo!;
  escolher(lembrada.get(grupo) ?? primeira, false, aba);
  if (foco) aba.focus();
};
for (const lista of document.querySelectorAll<HTMLElement>('#ramos [role="tablist"]')) {
  const botoes = [...lista.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  botoes.forEach((aba, i) => {
    aba.addEventListener('click', () => abrir(aba));
    aba.addEventListener('keydown', evento => {
      const destino = evento.key === 'ArrowRight' ? (i + 1) % botoes.length
        : evento.key === 'ArrowLeft' ? (i + botoes.length - 1) % botoes.length
        : evento.key === 'Home' ? 0 : evento.key === 'End' ? botoes.length - 1 : -1;
      if (destino < 0) return;
      evento.preventDefault();
      abrir(botoes[destino], true);
    });
  });
}
// Fonte carregada ou tela girada muda a largura das opções.
if ('ResizeObserver' in window) for (const lista of document.querySelectorAll<HTMLElement>('.escolha'))
  new ResizeObserver(() => {
    const opcao = lista.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!opcao || lista.hidden) return;
    const marca = lista.querySelector<HTMLElement>('.polegar')!;
    marca.style.width = `${opcao.offsetWidth}px`;
    marca.style.transform = `translateX(${opcao.offsetLeft}px)`;
  }).observe(lista);
form?.addEventListener('input', montarMensagem);
form?.addEventListener('submit', evento => { evento.preventDefault(); enviar?.click(); });

// /?ramo=loja abre direto no ramo, para usar em anúncio, vídeo ou mensagem.
// /#rua e /#corpo também abrem o ramo dono da faixa.
const daFaixa = document.querySelector<HTMLElement>('[data-so-ramo]' + (/^#(rua|corpo|paciente)$/.test(location.hash) ? location.hash : ':not(*)'));
escolher(daFaixa?.dataset.soRamo ?? new URLSearchParams(location.search).get('ramo') ?? 'obra');
// O ramo muda a altura da página: volta ao ponto pedido no endereço, como /?ramo=clinica#contato.
if (/^#[a-z-]+$/.test(location.hash)) document.querySelector(location.hash)?.scrollIntoView();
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

/** Corpo em 3D: o movimento.js toca o vídeo; aqui acendem os pontos do lado que aparece. */
const corpo = document.querySelector<HTMLElement>('#corpo'), giro = document.querySelector<HTMLVideoElement>('#corpo-video');
if (corpo && giro) {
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
}

/** O caminho da ordem de serviço e o do paciente: o ponto acompanha a rolagem e acende cada tela ao chegar. */
for (const caminho of document.querySelectorAll<HTMLElement>('.telas')) {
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
