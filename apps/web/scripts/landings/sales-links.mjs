import { compraNoWhatsapp } from './compra.mjs';

// Caminhos de compra e dúvida das páginas de produto. O checkout do site continua sendo o botão principal.
// Só anúncios confirmados no catálogo conectado; sem anúncio confirmado, a venda vai para o WhatsApp.
const LISTINGS = Object.freeze({
  'pdv-artisys': 'https://produto.mercadolivre.com.br/MLB-5225444179-sistema-pdv-completo-bares-restaurantes-lanchonetes-delivery-_JM',
  'artisys-finance': 'https://produto.mercadolivre.com.br/MLB-7631634798-sistema-financeiro-completo-contas-caixa-e-relatorios-_JM',
  nutriway: 'https://produto.mercadolivre.com.br/MLB-8231818100-software-para-nutricionista-prontuario-e-plano-alimentar-_JM'
});

export function whatsappHref(productName, hasListing) {
  const reason = hasListing ? 'tenho uma dúvida' : 'quero comprar ou tirar uma dúvida';
  return 'https://wa.me/5516982338805?text=' + encodeURIComponent(`Olá, vim pela página do ${productName} e ${reason}.`);
}

/** position: "topo" ou "final". Identifica o botão na contagem de cliques. */
export function renderSalesLinks(product, position, { button, text }) {
  const listing = LISTINGS[product.slug];
  const market = listing
    ? `<a class="${button}" href="${listing}" target="_blank" rel="noopener noreferrer">Comprar no Mercado Livre</a>`
    : '';
  // Com a compra já no WhatsApp, este botão fica só para dúvida: dois "comprar" iguais confundem.
  const soDuvida = product.status === 'demo' || Boolean(listing) || compraNoWhatsapp(product);
  const label = soDuvida ? 'Tirar dúvida no WhatsApp' : 'Comprar ou tirar dúvida no WhatsApp';
  return market
    + `<a class="${text}" data-wa-cta="duvida-${position}" href="${whatsappHref(product.name, soDuvida)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}
