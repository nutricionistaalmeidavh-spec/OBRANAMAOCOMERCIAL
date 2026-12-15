// Caminhos de compra e dúvida das páginas de produto. O checkout do site continua sendo o botão principal.
export const MERCADO_LIVRE_STORE = 'https://www.mercadolivre.com.br/pagina/artisys#from=share_eshop_hub_mobile';

// Só anúncios confirmados no catálogo conectado; sem anúncio confirmado, o botão abre a loja.
const LISTINGS = Object.freeze({
  'pdv-artisys': 'https://produto.mercadolivre.com.br/MLB-5225444179-sistema-pdv-completo-bares-restaurantes-lanchonetes-delivery-_JM',
  'artisys-finance': 'https://produto.mercadolivre.com.br/MLB-7631634798-sistema-financeiro-completo-contas-caixa-e-relatorios-_JM',
  nutridesk: 'https://produto.mercadolivre.com.br/MLB-5240301163-software-nutricionistas-prontuario-avaliaco-planos-e-_JM'
});

export function marketplaceLink(slug) {
  const listing = LISTINGS[slug];
  return listing
    ? { href: listing, label: 'Comprar no Mercado Livre' }
    : { href: MERCADO_LIVRE_STORE, label: 'Ver loja no Mercado Livre' };
}

export function whatsappHref(productName) {
  return 'https://wa.me/5516982338805?text=' + encodeURIComponent(`Olá, vim pela página do ${productName} e tenho uma dúvida.`);
}

/** position: "topo" ou "final". Identifica o botão na contagem de cliques. */
export function renderSalesLinks(product, position, { button, text }) {
  const market = marketplaceLink(product.slug);
  return `<a class="${button}" href="${market.href}" target="_blank" rel="noopener noreferrer">${market.label}</a>`
    + `<a class="${text}" data-wa-cta="duvida-${position}" href="${whatsappHref(product.name)}" target="_blank" rel="noopener noreferrer">Tirar dúvida no WhatsApp</a>`;
}
