import { readFileSync } from 'node:fs';
import { defineSeoConfig } from './vendor/artisys-seo/config.mjs';
import { productBelongsToCollection, withCanonicalCollections } from './catalog-collections.mjs';

const catalog = withCanonicalCollections(JSON.parse(readFileSync(new URL('./public/sistemas/products.json', import.meta.url), 'utf8')));
const canonicalSocialImage = (slug) => {
  const picture = catalog.products.find((product) => product.slug === slug)?.media?.cover;
  return picture?.src ? new URL(picture.src, 'https://artisys.dev').href : undefined;
};
const applicationCategory = {
  'Comércio': 'BusinessApplication',
  'Construção': 'BusinessApplication',
  'Saúde': 'HealthApplication',
  'Agro': 'BusinessApplication',
  'Financeiro': 'BusinessApplication'
};

function productPublicUrl(product) {
  if (product.pageMode === 'external') return new URL(product.externalHref, 'https://artisys.dev').href;
  if (product.pageMode === 'collection') {
    const collection = product.collections?.[0];
    return collection ? `https://artisys.dev/sistemas/${collection}/#${product.slug}` : 'https://artisys.dev/sistemas/';
  }
  return `https://artisys.dev/sistemas/${product.slug}/`;
}

const individualProducts = catalog.products.filter((product) => product.pageMode === 'individual');
const productPages = individualProducts.map((product) => {
  const url = `https://artisys.dev/sistemas/${product.slug}/`;
  const software = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: product.name,
    description: product.summary,
    applicationCategory: applicationCategory[product.category] || 'BusinessApplication',
    operatingSystem: product.type === 'desktop' ? 'Windows' : 'Web',
    url,
    provider: { '@id': 'https://artisys.dev/#organization' }
  };
  if (Number.isFinite(product.priceAmount)) {
    software.offers = {
      '@type': 'Offer',
      priceCurrency: 'BRL',
      price: String(product.priceAmount),
      availability: 'https://schema.org/InStock',
      url
    };
  }
  return {
    path: `/sistemas/${product.slug}`,
    ...(product.hidden ? { index: false } : {}),
    canonical: url,
    ...(canonicalSocialImage(product.slug) ? { image: canonicalSocialImage(product.slug) } : {}),
    title: product.seo.title,
    description: product.seo.description,
    schemaType: 'WebPage',
    changeFrequency: 'weekly',
    priority: product.featured ? 0.85 : 0.75,
    jsonLd: [software]
  };
});

const collectionPages = catalog.collections.map((collection) => {
  const products = catalog.products.filter((product) => productBelongsToCollection(product, collection));
  return {
    path: `/sistemas/${collection.slug}`,
    canonical: `https://artisys.dev/sistemas/${collection.slug}/`,
    title: collection.seo.title,
    description: collection.seo.description,
    schemaType: 'CollectionPage',
    changeFrequency: 'weekly',
    priority: collection.featured ? 0.82 : 0.7,
    jsonLd: [{
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: collection.name,
      itemListElement: products.map((product, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: product.name,
        url: productPublicUrl(product)
      }))
    }]
  };
});

export const artisysSeoConfig = defineSeoConfig({
  site: {
    name: 'ArtiSys',
    url: 'https://artisys.dev',
    language: 'pt-BR',
    organization: { name: 'ArtiSys', url: 'https://artisys.dev/' }
  },
  pages: [
    {
      path: '/gestãoholerites',
      ...(canonicalSocialImage('gestao-holerites') ? { image: canonicalSocialImage('gestao-holerites') } : {}),
      canonical: 'https://artisys.dev/gest%C3%A3oholerites/',
      title: 'ArtiSys Holerites | Folha de pagamento e recibos em PDF no Windows',
      description: 'ArtiSys Holerites: folha mensal, férias, 13º, rescisão e contracheques A4. Software desktop offline para Windows. Veja telas reais.',
      schemaType: 'WebPage',
      changeFrequency: 'monthly',
      priority: 0.84,
      jsonLd: [{
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'ArtiSys Holerites',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Windows',
        url: 'https://artisys.dev/gest%C3%A3oholerites/',
        provider: { '@id': 'https://artisys.dev/#organization' }
      }]
    },
    {
      path: '/oficina',
      ...(canonicalSocialImage('oficina') ? { image: canonicalSocialImage('oficina') } : {}),
      canonical: 'https://artisys.dev/oficina/',
      title: 'ArtiSys Oficina | Gestão de ordens, estoque e vendas no Windows',
      description: 'Organize ordens de serviço, clientes, veículos, estoque de peças, vendas e relatórios no ArtiSys Oficina. Conheça as telas reais do sistema.',
      schemaType: 'WebPage',
      changeFrequency: 'weekly',
      priority: 0.84,
      jsonLd: [{
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'ArtiSys Oficina',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Windows',
        url: 'https://artisys.dev/oficina/',
        provider: { '@id': 'https://artisys.dev/#organization' }
      }]
    },
    {
      path: '/wppprospector',
      ...(canonicalSocialImage('wppprospector') ? { image: canonicalSocialImage('wppprospector') } : {}),
      canonical: 'https://artisys.dev/wppprospector/',
      title: 'CRM ArtiSys WppProspector | Leads, vendas e WhatsApp no mesmo lugar',
      description: 'Organize leads, oportunidades, propostas, tarefas e conversas no CRM ArtiSys WppProspector. Funciona sem WhatsApp ou IA obrigatórios. Conheça a licença vitalícia.',
      schemaType: 'WebPage',
      changeFrequency: 'weekly',
      priority: 0.84,
      jsonLd: [{
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'ArtiSys WppProspector CRM',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Windows',
        url: 'https://artisys.dev/wppprospector/',
        provider: { '@id': 'https://artisys.dev/#organization' }
      }]
    },
    {
      path: '/advocacia',
      canonical: 'https://artisys.dev/advocacia/',
      title: 'Site e Sistema para Advogados e Escritórios de Advocacia | ArtiSys',
      description: 'Site jurídico personalizado, controle de prazos, gestão do escritório, documentos por modelos, portal do cliente e organização do primeiro atendimento, sem mensalidade de sistema.',
      schemaType: 'WebPage',
      changeFrequency: 'monthly',
      priority: 0.8,
      jsonLd: [{
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: 'Tecnologia para advogados e escritórios de advocacia',
        url: 'https://artisys.dev/advocacia/',
        provider: { '@id': 'https://artisys.dev/#organization' }
      }]
    },
    {
      path: '/links',
      index: false, // redireciona para a página inicial
      canonical: 'https://artisys.dev/links/',
      title: 'Central ArtiSys | Sistemas e canais oficiais',
      description: 'Sistemas ArtiSys no Mercado Livre, orçamento de sistema sob medida e canais oficiais no TikTok e WhatsApp.',
      schemaType: 'WebPage',
      changeFrequency: 'monthly',
      priority: 0.65
    },
    {
      path: '/',
      title: 'ArtiSys | Sistema para obra, loja, nutrição e advocacia',
      description: 'Escolha o ramo da sua empresa e veja o sistema funcionando: obra, loja com equipe na rua, nutrição e advocacia. Mais de 150 sistemas vendidos.',
      schemaType: 'WebPage',
      changeFrequency: 'weekly',
      priority: 1
    },
    {
      path: '/guia',
      canonical: 'https://artisys.dev/guia/',
      title: 'Do Prompt ao Software | Guia gratuito Artisys',
      description: '40 lições gratuitas: planeje, desenvolva e publique sistemas com agentes de IA, Git, GitHub Actions e deploy.',
      schemaType: 'WebPage',
      changeFrequency: 'monthly',
      priority: 0.85
    },
    {
      path: '/outros-sistemas',
      image: new URL('/wppprospector/media/hero-showcase-real.webp', 'https://artisys.dev').href,
      canonical: 'https://artisys.dev/outros-sistemas/',
      title: 'Outros sistemas ArtiSys | Comércio, financeiro, RH e mais',
      description: 'Sistemas ArtiSys prontos para comércio, financeiro, RH, oficina, CRM e amamentação, com telas e página de cada um.',
      schemaType: 'CollectionPage',
      changeFrequency: 'weekly',
      priority: 0.7
    },
    {
      path: '/sistemas',
      index: false, // redireciona para a página inicial
      image: new URL('/wppprospector/media/hero-showcase-real.webp', 'https://artisys.dev').href,
      canonical: 'https://artisys.dev/sistemas/',
      title: 'Sistemas ArtiSys | Softwares para empresas',
      description: 'Conheça os sistemas ArtiSys para comércio, construção, CRM, RH, saúde e financeiro. Veja telas reais e acesse a página de cada produto.',
      schemaType: 'CollectionPage',
      changeFrequency: 'weekly',
      priority: 0.9,
      jsonLd: [{
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'Sistemas ArtiSys',
        itemListElement: catalog.products.filter((product) => !product.hidden).map((product, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: product.name,
          url: productPublicUrl(product)
        }))
      }]
    },
    ...collectionPages,
    ...productPages
  ]
});
