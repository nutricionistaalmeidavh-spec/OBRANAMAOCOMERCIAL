/**
 * Compra dos sistemas com checkout próprio (os que têm checkoutOfferId em products.json).
 * false: o botão abre o checkout da ArtiSys, com Pix e cartão pelo Mercado Pago.
 * true: o botão abre o WhatsApp, para quando o checkout precisar ser pausado. É só trocar aqui; endereços e preços continuam em products.json.
 */
export const COMPRA_PELO_WHATSAPP = false;

const WHATSAPP = 'https://wa.me/5516982338805?text=';
export const compraNoWhatsapp = product => COMPRA_PELO_WHATSAPP && Boolean(product.checkoutOfferId);

export function linkDeCompra(product) {
  if (!compraNoWhatsapp(product)) return product.ctaHref;
  const preco = product.priceLabel + (product.pricePeriod ? '/' + product.pricePeriod : '');
  return WHATSAPP + encodeURIComponent(`Olá, vim pelo site da ArtiSys e quero comprar o ${product.name} (${preco}).`);
}
export const textoDeCompra = (product, texto = product.ctaLabel) => compraNoWhatsapp(product) ? 'Comprar pelo WhatsApp' : texto;
/** Posição no contador de cliques do WhatsApp; vazio quando a compra é no checkout. */
export const marcaDeCompra = (product, posicao) => compraNoWhatsapp(product) ? ` data-wa-cta="comprar-${posicao}"` : '';
