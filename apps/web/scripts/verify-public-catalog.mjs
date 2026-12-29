import assert from 'node:assert/strict';
import { COMPRA_PELO_WHATSAPP, linkDeCompra, textoDeCompra } from './landings/compra.mjs';
import { existsSync, readFileSync } from 'node:fs';

const publicRoot = new URL('../public/', import.meta.url);
const readPublic = (relativePath) => readFileSync(new URL(relativePath, publicRoot), 'utf8');
const readCatalog = (relativePath) => readPublic(`sistemas/${relativePath}`);
const html = readCatalog('index.html');
const css = readCatalog('catalog.css');
const js = readCatalog('catalog.js');
const detailCss = readCatalog('product-page.css');
assert.match(detailCss, /--bg:#0a1734/, 'Financeiro keeps the dark shell in the brand navy');
assert.match(detailCss, /--paper:#e6efff/, 'product page includes a light reading surface');
assert.match(detailCss, /--accent:#0257e6/, 'primary buttons use the ArtiSys blue');
assert.match(detailCss, /font-family:"Rethink Sans"/, 'unified typography');
assert.match(detailCss, /\.product-facts\{[\s\S]*?grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/, 'compact facts grid');
assert.match(detailCss, /@media\(max-width:560px\)/, 'mobile layout is explicitly supported');
assert.match(detailCss, /:focus-visible/, 'keyboard focus must remain visible');
assert.match(detailCss, /prefers-reduced-motion:reduce/, 'reduced motion preference must be preserved');
assert.doesNotMatch(detailCss, /#55d6a8|#8cf0cc|#07111f/i, 'outdated mint and blue palette removed');

const atlasPath = new URL('sistemas/pdv-artisys/media/pdv-gallery-atlas.avif', publicRoot);
assert.ok(existsSync(atlasPath), 'original PDV ArtiSys gallery atlas must be published');
const atlas = readFileSync(atlasPath);
assert.ok(atlas.byteLength > 5500 && atlas.byteLength < 160000, 'gallery atlas must be compact but nonempty');
assert.equal(atlas.subarray(4, 12).toString(), 'ftypavif', 'gallery must be a real AVIF image');
const pdvCss = readCatalog('pdv-artisys-gallery.css');
assert.match(pdvCss, /pdv-gallery-atlas\.avif/, 'gallery references uploaded image asset');
assert.match(pdvCss, /@media\(max-width:650px\)/, 'mobile gallery stays compact');
assert.match(pdvCss, /\.product-hero--pdv/, 'gallery affects PDV hero only');
assert.doesNotMatch(pdvCss, /javascript:|url\(['"]?https?:/i, 'gallery must not load scripts or remote images');
// Media provenance: files imported from the successful ArtiSys Financeiro Electron QA artifact.
const financeMediaRoot = 'sistemas/artisys-finance/media/';
for (const filename of [
  'dashboard-real.webp', 'contas-real.webp', 'dre-real.webp',
  'crm-funil-real.webp', 'crm-agenda-real.webp', 'crm-indicadores-real.webp',
]) {
  const imagePath = new URL(financeMediaRoot + filename, publicRoot);
  assert.ok(existsSync(imagePath), 'Financeiro real screenshot missing: ' + filename);
  const imageBytes = readFileSync(imagePath);
  assert.ok(imageBytes.byteLength > 10000 && imageBytes.byteLength < 500000, 'Financeiro screenshot size invalid: ' + filename);
  assert.equal(imageBytes.subarray(0, 4).toString(), 'RIFF', 'Financeiro screenshot must be a real WebP: ' + filename);
  assert.equal(imageBytes.subarray(8, 12).toString(), 'WEBP', 'Financeiro screenshot must use WebP format: ' + filename);
}

// Explicitly selected open-source stack: actual npm imports inside one isolated React island.
// The static HTML remains canonical content and still works without the enhancements.
const financeStackEntry = readFileSync(new URL('../src/finance-landing/entry.tsx', import.meta.url), 'utf8');
const financeStackUi = readFileSync(new URL('../src/finance-landing/ui/button.tsx', import.meta.url), 'utf8');
const financeStackMotion = readFileSync(new URL('../src/finance-landing/motion-primitives/text-effect.tsx', import.meta.url), 'utf8');
const financeMagicUi = readFileSync(new URL('../src/finance-landing/magic-ui/border-beam.tsx', import.meta.url), 'utf8');
const financeStackOptions = readFileSync(new URL('../src/finance-landing/optional-effects.ts', import.meta.url), 'utf8');
const financeAnalytics = readFileSync(new URL('../src/finance-landing/umami.ts', import.meta.url), 'utf8');
const financePackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.match(financeStackEntry, /embla-carousel-react/, 'Embla carousel must be actually imported');
assert.match(financeStackEntry, /motion\/react/, 'Motion must animate real gallery transitions');
assert.match(financeStackEntry, /createRoot/, 'isolate React on finance gallery without re-rendering the site');
assert.match(financeStackUi, /@radix-ui\/react-slot/, 'shadcn-style buttons use accessible Radix Slot');
assert.match(financeStackMotion, /motion\/react/, 'Motion Primitives typography is functional');
assert.match(financeMagicUi, /finance-border-beam/, 'local Magic UI visual accent exists');
assert.match(financeStackOptions, /import\(['"]lenis['"]\)/, 'Lenis is opt-in, not core');
assert.match(financeStackOptions, /@tsparticles\/slim/, 'tsParticles is opt-in, not core');
assert.match(financeStackEntry, /react-parallax-tilt/, 'React tilt is an optional dynamic import');
assert.match(financeAnalytics, /data-website-id/, 'Umami configuration is explicit');
assert.match(financeAnalytics, /https:/, 'Umami requires HTTPS and explicit self-hosted URL');
assert.doesNotMatch(financeStackEntry + financeAnalytics, /https:\/\/cdn\.|unpkg\.com|jsdelivr/, 'no runtime CDN dependency');
for (const dependency of [
  'react','react-dom','motion','embla-carousel-react',
  'react-parallax-tilt','lenis','@tsparticles/engine','@tsparticles/slim',
  '@radix-ui/react-slot','class-variance-authority','clsx'
]) assert.ok(financePackage.dependencies[dependency], 'missing zero-cost open-source dependency ' + dependency);

const financeDesignCss = readCatalog('artisys-finance-gallery.css');
const financeIslandCss = readCatalog('artisys-finance-island.css');
assert.match(financeIslandCss, /\.finance-embla-viewport/, 'actual Embla viewport is styled locally');
assert.match(financeIslandCss, /prefers-reduced-motion:reduce/, 'carousel honors reduced motion');
const financeDesignJs = readCatalog('artisys-finance-motion.js');
assert.match(financeDesignCss, /\.finance-page \.product-hero/, 'hero styles are product-scoped');
assert.match(financeDesignCss, /--finance-night:var\(--bg\)/, 'Financeiro inherits brand night token');
assert.match(financeDesignCss, /--finance-accent:var\(--accent\)/, 'Financeiro inherits brand purple');
assert.match(financeDesignCss, /--finance-paper:var\(--paper\)/, 'Financeiro inherits brand paper');
assert.match(financeDesignCss, /\.finance-gallery-shell\{background:var\(--finance-night\)/, 'gallery uses a distinct dark full-width surface');
assert.match(financeDesignCss, /\.content-section:nth-child\(even\)/, 'content alternates surfaces');
assert.doesNotMatch(financeDesignCss, /#6d22d1|#6420c4|#ef62d8|#9926b0|#bd439c/i, 'unapproved magenta hero palette cannot return');
assert.match(financeDesignCss, /@media\s*\(max-width:\s*768px\)/, 'hero collapses for mobile');
assert.match(financeDesignCss, /prefers-reduced-motion:\s*reduce/, 'motion preference honored');
assert.match(financeDesignCss, /grid-auto-flow:\s*dense/, 'bento layout has no holes');
assert.match(financeDesignJs, /IntersectionObserver/, 'native in-view reveal');
assert.match(financeDesignJs, /window\.matchMedia/, 'motion capability detected');
assert.doesNotMatch(financeDesignJs, /https?:\/\/|MutationObserver|fetch\(/, 'no runtime external requests or DOM mutation observer');
const catalog = JSON.parse(readCatalog('products.json'));

assert.equal(catalog.version, 3, 'catalog version must be 3 after presentation-mode rollout');
assert.equal(catalog.products.length, 12, 'the existing items and the dedicated landing destinations must be present');
assert.equal(catalog.collections.length, 1, 'only Agro collection is approved for this rollout');
assert.equal(catalog.collections[0].slug, 'agro');


const directCheckoutOffers = new Map([
  ['pdv-nexus', ['pdv-nexus', 39.90]],
  ['pdv-artisys', ['pdv-artisys-restaurantes', 89.90]],
  ['artisys-finance', ['artisys-sistema-financeiro', 149.28]],
  ['obra-na-mao', ['obra-na-mao', 299.90]]
]);
for (const [slug, [offerId, price]] of directCheckoutOffers) {
  const product = catalog.products.find((candidate) => candidate.slug === slug);
  assert.ok(product, 'missing canonical commercial product: ' + slug);
  assert.equal(product.pageMode, 'individual', 'commercial product must have a dedicated page: ' + slug);
  assert.equal(product.checkoutOfferId, offerId, 'checkout offer id mismatch: ' + slug);
  assert.equal(product.ctaHref, 'https://pagamentos-artisys-central.nutricionistaalmeidavh.workers.dev/comprar?oferta=' + offerId);
  assert.equal(product.priceAmount, price, 'spreadsheet price mismatch: ' + slug);
  assert.equal(product.priceLabel, new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(price).replace(/\u00a0/g, ' '), 'public price mismatch: '+slug);
  const page = readCatalog(slug+'/index.html');
  assert.equal((page.match(/data-product-cta/g)||[]).length, 2, 'both buy buttons must target checkout');
  // Com a compra pelo WhatsApp ligada (landings/compra.mjs), nenhum botão pode levar ao checkout.
  assert.ok(page.includes('href="'+linkDeCompra(product)+'"'), 'purchase link must appear in generated product page: ' + slug);
  assert.equal(new RegExp('<a [^>]*href="[^"]*comprar\\?oferta=').test(page), !COMPRA_PELO_WHATSAPP, 'purchase channel mismatch: ' + slug);
  // 12/2026: Mercado Livre e WhatsApp são opções extras; o checkout segue sendo o botão principal.
  assert.doesNotMatch(page, /data-product-cta[^>]*mercadolivre/, 'Mercado Livre cannot replace the direct checkout: ' + slug);
  const marketplaceAt = page.indexOf('mercadolivre.com.br');
  assert.ok(marketplaceAt === -1 || page.indexOf('data-product-cta') < marketplaceAt, 'direct checkout must come first: ' + slug);
}

const excluded = ['compatibiliza-bim', 'wpp-prospector', 'wppprospector', 'republica'];
for (const slug of excluded) assert.ok(!catalog.products.some((product) => product.slug === slug), `${slug} must stay out of the catalog`);

const allowedTypes = new Set(['desktop', 'web', 'saas']);
const legacyId = 'MLB7417818080';
assert.ok(!catalog.products.some(p => p.slug === 'oficina-agricola' || p.marketplaceItemId === legacyId), 'legacy Oficina Agrícola must never reappear as canonical');
for (const [slug, href] of Object.entries({
  'gestao-holerites': '/gest%C3%A3oholerites/',
  'oficina': '/oficina/'
})) {
  const product = catalog.products.find(p => p.slug === slug);
  assert.ok(product, `missing linked landing page: ${slug}`);
  assert.equal(product.pageMode, 'external');
  assert.equal(product.externalHref, href);
  assert.ok(existsSync(new URL(href.endsWith('/') ? href.slice(1) + 'index.html' : href.slice(1) + '/index.html', publicRoot)), `existing page must remain: ${href}`);
}

const allowedModes = new Set(['individual', 'external', 'collection']);
const slugs = new Set();
const individual = [];
for (const product of catalog.products) {
  assert.match(product.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(!slugs.has(product.slug), `duplicate slug: ${product.slug}`);
  slugs.add(product.slug);
  assert.ok(allowedTypes.has(product.type), `invalid type: ${product.slug}`);
  assert.ok(allowedModes.has(product.pageMode), `invalid page mode: ${product.slug}`);
  assert.equal(typeof product.name, 'string');
  assert.equal(typeof product.category, 'string');
  assert.equal(typeof product.status, 'string');
  assert.equal(typeof product.priceLabel, 'string');
  assert.equal(typeof product.summary, 'string');
  assert.equal(typeof product.audience, 'string');
  assert.ok(Array.isArray(product.features) && product.features.length >= 3, `${product.slug} needs features`);
  assert.equal(typeof product.featured, 'boolean');
  assert.equal(typeof product.ctaLabel, 'string');
  assert.ok(product.ctaHref.startsWith('/') || product.ctaHref.startsWith('https://'));
  assert.equal(typeof product.seo?.title, 'string');
  assert.equal(typeof product.seo?.description, 'string');
  if (product.collections) assert.ok(product.collections.every((slug) => catalog.collections.some((collection) => collection.slug === slug)), `${product.slug} references unknown collection`);
  if (product.accessHref) assert.ok(product.accessHref.startsWith('/') || product.accessHref.startsWith('https://'));

  if (product.pageMode === 'individual') {
    individual.push(product.slug);
    const page = readCatalog(`${product.slug}/index.html`);
    const canonical = `https://artisys.dev/sistemas/${product.slug}/`;
    assert.ok(page.includes(product.name));
    assert.ok(page.includes(`<link rel="canonical" href="${canonical}">`));
    assert.match(page, /<meta property="og:title"/i);
    assert.match(page, /<meta name="twitter:card"/i);
    assert.match(page, /<script type="application\/ld\+json">/i);
    if (!['obra-na-mao', 'pospdv', 'pdv-frota-rastreio'].includes(product.slug)) assert.match(page, /class="product-hero(?: product-hero--(?:pdv|corpo))?"/i);
    assert.match(page, /data-product-cta/i);
    if (product.slug === 'pospdv') {
      assert.match(page, /pospdv\/landing\.css/);
      assert.match(page, /dados de demonstração/);
      assert.match(page, /não acompanham/i);
      for (const shot of ['caixa','mesas','cozinha','produtos','financeiro']) {
        const file = new URL('sistemas/pospdv/media/' + shot + '.webp', publicRoot);
        assert.ok(existsSync(file), 'POSPDV screenshot missing: ' + shot);
        assert.equal(readFileSync(file).subarray(8,12).toString(), 'WEBP');
        assert.ok(page.includes('/sistemas/pospdv/media/' + shot + '.webp'));
      }
    }
    if (product.slug === 'agente-vendas') {
      for (const peca of ['papo', 'horas', 'cota']) assert.ok(page.includes(`data-mov="${peca}"`), 'Agente Vendas sem a animação: ' + peca);
      for (const shot of ['conversa', 'sugestoes', 'avaliacao', 'leads', 'produtos', 'horarios', 'perfil', 'bolo']) {
        assert.ok(page.includes(`../agente-vendas-telas/${shot}.webp`), 'tela ausente na página: ' + shot);
        assert.equal(readFileSync(new URL(`sistemas/agente-vendas-telas/${shot}.webp`, publicRoot)).subarray(8, 12).toString(), 'WEBP');
      }
      assert.match(page, /loja e clientes fictícios/, 'telas identificadas como exemplo');
      assert.match(page, /R\$ 19,90 e o Automático, R\$ 39,90/, 'preço dos dois planos');
      assert.doesNotMatch(page, /em breve/i, 'já está à venda');
      assert.equal(page.match(/data-product-cta href="https:\/\/agente\.artisys\.dev\/assinar"/g)?.length, 2, 'os dois botões abrem a assinatura');
    }
    if (product.slug === 'pdv-frota-rastreio') {
      assert.match(page, /href="\/sistemas\/pdv-frota-rastreio\.css"/, 'PDV com rastreio tem folha própria');
      for (const shot of ['loja-1440', 'ordem', 'equipe', 'tecnico', 'lucro']) {
        assert.ok(page.includes(`/images/home/${shot}.webp`), 'tela ausente na página: ' + shot);
        assert.ok(existsSync(new URL(`images/home/${shot}.webp`, publicRoot)), 'arquivo ausente: ' + shot);
      }
      assert.match(page, /empresas e pessoas fictícias/, 'telas identificadas como exemplo');
      assert.doesNotMatch(page, /R\$/, 'sem preço por decisão comercial');
    }
    if (product.slug === 'obra-na-mao') {
      assert.match(page, /href="\/sistemas\/obra-na-mao-media\/obra-na-mao\.css"/, 'Obra na Mão has its own landing stylesheet');
      assert.match(page, /data-mov="grafico"/, 'Obra na Mão chart takes the place of the zoomed panel');
      for (const shot of ['painel', 'obras-zoom', 'caixa-zoom', 'contas-zoom', 'rdo-zoom', 'celular-zoom', 'folha-zoom', 'estoque-zoom', 'dre-zoom']) {
        assert.ok(page.includes(`/sistemas/obra-na-mao-media/${shot}.webp`), 'Obra na Mão real screenshot missing: ' + shot);
        assert.ok(existsSync(new URL(`sistemas/obra-na-mao-media/${shot}.webp`, publicRoot)), 'screenshot file missing: ' + shot);
      }
      assert.match(page, /dados de demonstração/, 'Honest QA screenshot labeling');
      assert.match(page, /por ano/i, 'annual license is explicit');
      assert.doesNotMatch(page, /pagamento único/i, 'Obra na Mão is an annual license');
      assert.ok(page.includes(product.priceLabel), 'commercial price unchanged');
      assert.doesNotMatch(page, /Os módulos operacionais mudam/, 'internal FAQ must not be public');
    }
    if (product.slug === 'artisys-finance') {
      assert.match(page, /href="\.\.\/artisys-finance-gallery\.css"/, 'Finance has a dedicated scoped stylesheet');
      assert.match(page, /id="financeiro-em-acao"/, 'Finance includes real gallery');
      assert.match(page, /id="finance-conversion-title"/, 'Finance explains confirmed CRM conversion');
      assert.match(page, /crm-funil-real\.webp/, 'CRM Kanban screenshot');
      assert.match(page, /crm-agenda-real\.webp/, 'CRM agenda screenshot');
      assert.match(page, /crm-indicadores-real\.webp/, 'CRM indicators screenshot');
      assert.match(page, /dashboard-real\.webp/, 'Finance dashboard screenshot');
      assert.match(page, /dados de demonstração/, 'Honest QA screenshot labeling');
      assert.equal((page.match(/class="finance-gallery-card(?: finance-gallery-card--wide)?"/g) || []).length, 5, 'Finance gallery has five real feature screens');
      assert.match(page, /class="finance-header-inner"/, 'finance has editorial navigation');
      assert.match(page, /class="finance-gallery-shell"/, 'Financeiro CRM gallery has a full-width dark brand surface');
      assert.match(page, /id="finance-react-carousel"/, 'Embla progressive enhancement uses existing canonical screenshot markup');
      assert.match(page, /src="\/assets\/finance-landing\.js"/, 'self-hosted React island compiled into local static asset');
      assert.match(page, /data-umami-event="finance_checkout"/, 'canonical buy CTA emits Umami event when configured');
      assert.match(page, /data-umami-event="finance_gallery"/, 'gallery entry event can be tracked without required service');
      assert.match(page, /class="finance-hero-inner"/, 'finance uses an editorial screenshot hero');
      assert.match(page, /class="finance-wave"/, 'finance uses SVG wave');
      assert.match(page, /class="finance-feature-grid"/, 'finance has feature triptych');
      assert.match(page, /class="finance-motion-root"/, 'finance has scoped motion root');
      assert.match(page, /src="\.\.\/artisys-finance-motion\.js" defer/, 'motion script is local to this page');
      assert.match(page, /href="#financeiro-em-acao"/, 'secondary CTA opens real evidence');
      assert.match(page, /class="finance-hero-screenshot"/, 'hero includes real screenshot');
      assert.match(page, /id="finance-conversion-title"/, 'CRM confirmation remains');
      assert.doesNotMatch(page, /gsap\.min\.js|cdnjs|unpkg|jsdelivr/i, 'core uses no external animation library');
      assert.doesNotMatch(page, /MutationObserver|createElement\(/i, 'motion does not need DOM mutations');
    }
    if (product.slug === 'pdv-artisys') {
      assert.match(page, /class="product-hero product-hero--pdv"/, 'PDV receives compact editorial hero only');
      assert.match(page, /href="\.\.\/pdv-artisys-gallery\.css"/, 'PDV includes scoped gallery stylesheet');
      assert.match(page, /id="pdv-em-acao"/, 'PDV gallery section is present');
      assert.equal((page.match(/class="pdv-gallery-card"/g) || []).length, 3, 'gallery shows three secondary previews');
      for (const name of ['Balcão e caixa', 'Mesas e comandas', 'Garçom e cozinha']) assert.ok(page.includes(name), 'PDV gallery missing ' + name);
      assert.match(page, /pdv-photo--overview/, 'PDV hero references the overview quadrant');
      // O único script permitido é o de movimento, comum a todo o site.
      assert.doesNotMatch(page.replace('<script src="/movimento.js"></script>', ''), /<script[^>]*src=|fetch\(|MutationObserver|createElement\(/i, 'gallery is static with no browser mutations');
    } else {
      assert.doesNotMatch(page, /pdv-artisys-gallery\.css|pdv-em-acao|pdv-photo|product-hero--pdv/, 'other product pages must remain unchanged');
    }

    if (!['obra-na-mao', 'pospdv', 'pdv-frota-rastreio'].includes(product.slug)) {
    assert.match(page, product.slug === 'artisys-finance' ? /<meta name="theme-color" content="#0a1734">/ : /<meta name="theme-color" content="#ffffff">/, 'theme-color follows the page shell');
    assert.match(page, /<link rel="stylesheet" href="\.\.\/product-page\.css">/, 'common generated stylesheet');
    assert.match(page, /href="\/marca\.css"/, 'brand typography');
    assert.match(page, /<div class="product-details">/, 'readable light content wrapper');
    assert.match(page, /<aside class="product-facts" aria-label="Resumo comercial">/, 'facts remain accessible');
    assert.match(page, /<a class="back-link" href="\/outros-sistemas\/">Todos os sistemas<\/a>/, 'catalogue back-link preserved');
    assert.match(page, /<a class="brand(?: marca)?" href="\/" aria-label="ArtiSys, página inicial">/, 'home link preserved');
    assert.ok(page.includes(`<strong>${product.priceLabel}</strong>`), 'commercial price unchanged');
    }
    assert.equal((page.match(/data-product-cta/g) || []).length, 2, 'both original CTA locations remain');
    assert.ok(page.includes(`href="${linkDeCompra(product)}"`), 'the call-to-action follows the purchase channel');
    assert.ok(page.includes(`>${textoDeCompra(product)}</a>`), 'CTA copy follows the purchase channel');
    if (product.accessHref) {
      assert.ok(page.includes(`href="${product.accessHref}"`), 'customer portal URL must remain unchanged');
      assert.equal((page.match(/>Já sou cliente<\/a>/g) || []).length, 2);
    }

    const approvedFinanceModule = '<script type="module" src="/assets/finance-landing.js"></script>';
    const securitySurface = product.slug === 'artisys-finance'
      ? page.replace(approvedFinanceModule, '')
      : page;
    if (product.slug === 'artisys-finance') {
      assert.equal(page.split(approvedFinanceModule).length - 1, 1, 'exactly one local Financeiro module is allowed');
    }
    assert.doesNotMatch(securitySurface, /\/src\/|cloudflare-client|\/api\/|portal\.ts|owner\.ts|field\.ts|type="module"/i, 'no private API or unauthorized module on commercial pages');
  }
}

assert.deepEqual(individual.sort(), ['artisys-finance', 'nutriway', 'obra-na-mao', 'pdv-artisys', 'pdv-nexus', 'clinica', 'agente-vendas', 'pospdv', 'pdv-frota-rastreio'].sort());

const lactation = catalog.products.find((product) => product.slug === 'consultora-amamentacao');
assert.ok(lactation, 'Consultora de Amamentação must exist');
assert.equal(lactation.name, 'Consultora de Amamentação');
assert.equal(lactation.pageMode, 'external');
assert.equal(lactation.externalHref, 'https://deboralactacao.com/comercial/');
assert.ok(!existsSync(new URL('sistemas/consultora-amamentacao/index.html', publicRoot)), 'external product must not generate duplicate ArtiSys landing');

const agro = readCatalog('agro/index.html');
assert.match(agro, /<link rel="canonical" href="https:\/\/artisys\.dev\/sistemas\/agro\/">/i);
for (const slug of ['oficina-agricola', 'sistema-lavoura', 'pecuaria', 'maquinas-agricolas', 'frota-manutencao']) assert.doesNotMatch(agro, new RegExp(`data-product="${slug}"`), `${slug} must not reappear in the Agro collection`);
assert.doesNotMatch(agro, /cloudflare-client|\/api\/|portal\.ts|owner\.ts|field\.ts/i);

assert.match(html, /<title>.*ArtiSys.*Sistemas.*<\/title>/i);
assert.doesNotMatch(html, /catalog-showcase|id="product-count"|id="collection-count"/i, 'misleading numeric showcase must be removed');
assert.match(html, /id="collection-grid"/i, 'consolidated collections anchor must remain');
assert.match(js, /hub\.dataset\.collectionHub\s*=\s*'true'/, 'the three collections must render inside one hub card');
assert.match(css, /\.collections-hub\{/, 'the hub must have its own responsive styling');
for (const slug of ['loja-online', 'oficina-agricola', 'sistema-lavoura', 'pecuaria', 'maquinas-agricolas', 'frota-manutencao']) {
  assert.ok(!catalog.products.some(product => product.slug === slug), `${slug} must not be advertised without a real offer`);
}
const collections = JSON.parse(readCatalog('collections.json')).collections;
assert.deepEqual(collections.map(item => item.slug), ['agro', 'saude']);
assert.match(js, /for \(const collection of state\.collections\)/, 'keep the three destinations inside one card');
assert.match(html, /rel="canonical" href="https:\/\/artisys\.dev\/sistemas\/"/i);
assert.match(html, /id="catalog-grid"/i);
assert.match(html, /src="\.\/marketplace-feed\.js"/i, 'catalog must load shared approved marketplace feed client');
assert.match(js, /fetch\(['"]\.\/products\.json['"]\)/i);
assert.match(js, /function productDestination/i);
assert.match(js, /ArtiSysMarketplace/i, 'catalog must enrich static products from approved marketplace feed');
assert.doesNotMatch(js, /fetch\(['"]\/api\//i, 'site must never call a local private API route');
assert.doesNotMatch(js, /cloudflare-client|portal\.ts|owner\.ts|field\.ts/i);
assert.ok(css.length > 3000);
new Function(js);

assert.ok(existsSync(new URL('sistemas/marketplace-feed.js', publicRoot)), 'shared marketplace feed client missing');
const feedClient = readCatalog('marketplace-feed.js');
assert.match(feedClient, /artisys-mercadolivre\.nutricionistaalmeidavh\.workers\.dev\/api\/site-catalog\/feed/i);
assert.match(feedClient, /AbortController/i, 'marketplace feed must have a timeout/fallback boundary');
assert.match(feedClient, /mergeApprovedFeed/i, 'approved marketplace data must merge without duplicating static slugs');
assert.match(feedClient, /CANONICAL_MARKETPLACE_ITEMS/, 'legacy Mercado Livre titles must be consolidated under the four canonical site pages');
assert.match(feedClient, /HIDDEN_UNLINKED_SLUGS/, 'unlinked products must not return through the marketplace feed');
assert.match(feedClient, /canonicalProductSlugForItemId/, 'canonical IDs must be available for collection deduplication');
assert.match(feedClient, /checkoutOfferId/, 'Mercado Livre prices cannot override checkout prices');
assert.match(js, /!product\.checkoutOfferId/, 'checkout systems must not show an alternate Mercado Livre purchase link');
assert.doesNotMatch(feedClient, /item\.collection\s*!==\s*['"]agro['"]/i, 'marketplace feed must accept every published canonical collection');
assert.doesNotMatch(feedClient, /ADMIN_|password|token|authorization/i, 'public feed client must not contain credentials');
new Function(feedClient);

assert.match(agro, /id="marketplace-collection-extra"/i, 'Agro collection must have a dynamic approved-feed slot');
assert.match(agro, /src="\.\.\/marketplace-feed\.js"/i);
assert.match(agro, /src="\.\.\/marketplace-collection\.js"/i);
const collectionClient = readCatalog('marketplace-collection.js');
assert.match(collectionClient, /marketplace-collection-extra/);
assert.match(collectionClient, /collection === collectionSlug/);
assert.match(collectionClient, /canonicalProductSlugForItemId/, 'collection must not reintroduce duplicated Mercado Livre listings for canonical systems');
new Function(collectionClient);

assert.ok(existsSync(new URL('sistemas/produto/index.html', publicRoot)), 'generic approved marketplace product page missing');
const marketplacePage = readCatalog('produto/index.html');
assert.match(marketplacePage, /<meta name="robots" content="noindex,follow">/i, 'query-based marketplace product detail must stay noindex');
assert.match(marketplacePage, /src="\.\.\/marketplace-feed\.js"/i);
assert.match(marketplacePage, /src="\.\.\/marketplace-product\.js"/i);
const productClient = readCatalog('marketplace-product.js');
assert.match(productClient, /URLSearchParams/);
assert.match(productClient, /item_id/);
assert.match(productClient, /pictures/);
assert.match(productClient, /permalink/);
new Function(productClient);

console.log('Public catalog contract OK:', {
  products: catalog.products.length,
  individualPages: individual.length,
  collections: catalog.collections.length,
  externalProducts: catalog.products.filter((product) => product.pageMode === 'external').length,
  marketplaceFeed: true,
  isolated: true
});
