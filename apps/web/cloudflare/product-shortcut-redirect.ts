/** Short, memorable product URLs that would otherwise fall back to the SPA home. */
const SHORTCUTS: Record<string, string> = {
  '/obranamao': '/sistemas/obra-na-mao/',
  '/obra-na-mao': '/sistemas/obra-na-mao/',
  '/agente-vendas': '/sistemas/agente-vendas/',
  // O WppProspector saiu do site em 12/2026; o atendimento por WhatsApp agora é o Agente Vendas.
  '/wppprospector': '/sistemas/agente-vendas/',
  '/wppprospector/index.html': '/sistemas/agente-vendas/',
  // O NutriDesk virou NutriWay em 12/2026.
  '/sistemas/nutridesk': '/sistemas/nutriway/',
  // O PDV Nexus saiu do site por decisão comercial.
  '/sistemas/pdv-nexus': '/outros-sistemas/',
  // A coleção Negócios foi desativada em 12/2026.
  '/sistemas/negocios': '/outros-sistemas/',
  // Landing antiga: links já divulgados caíam na home.
  '/comercial': '/outros-sistemas/',
  // As listas /sistemas/ e /links/ competiam com a página inicial e foram desativadas.
  // As páginas de cada produto (/sistemas/<produto>/) continuam no ar.
  '/sistemas': '/',
  '/sistemas/index.html': '/',
  '/links': '/',
  '/links/index.html': '/',
};

export function handleProductShortcutRedirect(request: Request): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const current = new URL(request.url);
  const key = current.pathname.replace(/\/+$/, '').toLowerCase();
  const path = SHORTCUTS[key];
  if (!path) return null;
  const target = new URL(path, current.origin);
  target.search = current.search;
  return Response.redirect(target.toString(), 301);
}
