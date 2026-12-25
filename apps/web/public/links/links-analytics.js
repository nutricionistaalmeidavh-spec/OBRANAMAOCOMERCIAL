/* Central ArtiSys /links — contadores agregados sem cookies, identificadores ou bibliotecas externas. */
(() => {
  'use strict';
  const endpoint = '/api/links/metrics';
  const ids = new Set([
    'site-logo', 'site-principal', 'diagnostico', 'sistemas', 'mercado-livre',
    'ml-obra-na-mao', 'ml-barbearia', 'ml-oficina', 'tiktok', 'whatsapp-social',
    'vitrine-artisys', 'kit-artisys',
    'ramo-obra', 'ramo-loja', 'ramo-consultorio', 'ramo-clinica', 'ramo-advocacia', 'ramo-outro'
  ]);
  // Rótulo curto da publicação que trouxe a visita (ex.: artisys.dev/links/?s=tt-0142).
  // Não identifica a pessoa: é só o nome da campanha, com alfabeto e tamanho limitados.
  const sourcePattern = /^(tt|ig|yt|bio|ads|mail)-[a-z0-9]{1,12}$/;
  // Lido da própria URL a cada evento: sem cookies, sem armazenamento local.
  function campaignSource() {
    try {
      const params = new URLSearchParams(location.search);
      const value = (params.get('s') || params.get('utm_content') || params.get('utm_source') || '')
        .trim().toLowerCase();
      return sourcePattern.test(value) ? value : '';
    } catch {
      return '';
    }
  }

  function record(payload) {
    const source = campaignSource();
    if (source) payload.source = source;
    const message = JSON.stringify(payload);
    try {
      // O Beacon mantém o envio na navegação para outros sites.
      if (typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([message], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(endpoint, blob)) return;
      }
      void fetch(endpoint, {
        method: 'POST', credentials: 'omit', keepalive: true,
        headers: { 'content-type': 'text/plain;charset=UTF-8' },
        body: message
      }).catch(() => {});
    } catch {
      // Telemetria nunca pode interromper navegação, login ou links externos.
    }
  }

  record({ type: 'view' });
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest('a[data-link-id]');
    const linkId = link?.getAttribute('data-link-id') || '';
    if (!ids.has(linkId)) return;
    record({ type: 'click', linkId });
  }, { capture: true });
})();
