/** Página inicial: o ramo escolhido troca o painel e já preenche o pedido de contato. */
const abas = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"][data-ramo]')];
const form = document.querySelector<HTMLFormElement>('#contato-form');
const enviar = document.querySelector<HTMLAnchorElement>('#contato-enviar');
const campo = (nome: string) => form?.elements.namedItem(nome) as HTMLInputElement | HTMLSelectElement | null;

function escolher(ramo: string, foco = false) {
  if (!abas.some(aba => aba.dataset.ramo === ramo)) return;
  for (const aba of abas) {
    const ativa = aba.dataset.ramo === ramo;
    aba.setAttribute('aria-selected', String(ativa));
    aba.tabIndex = ativa ? 0 : -1;
    document.getElementById(`painel-${aba.dataset.ramo}`)!.hidden = !ativa;
    if (ativa && foco) aba.focus();
  }
  const seletor = campo('ramo');
  if (seletor) seletor.value = ramo;
  montarMensagem();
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
escolher(new URLSearchParams(location.search).get('ramo') ?? 'obra');

// As telas dos outros ramos só carregam depois da página pronta, para a troca ser imediata.
addEventListener('load', () => setTimeout(() => {
  document.querySelectorAll<HTMLImageElement>('.ramo-tela img[loading="lazy"]').forEach(img => { img.loading = 'eager'; });
}, 800));
