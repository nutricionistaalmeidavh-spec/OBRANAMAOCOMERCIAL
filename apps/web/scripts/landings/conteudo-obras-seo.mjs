// Dados de busca do guia de obras. Fica separado para seo.config.mjs não depender do gerador de HTML.
import { PAGINAS } from './conteudo-obras-textos.mjs';

const SITE = 'https://artisys.dev';
const IMAGEM = `${SITE}/sistemas/obra-na-mao-media/painel.webp`;
export const ATUALIZADO = '2026-12-29';
export const GUIA = {
  titulo: 'Controle de obra na prática: RDO, material, medição e lucro',
  seo: 'Controle de obra: RDO, material, medição e lucro',
  descricao: 'Guia gratuito para quem toca obra: como preencher o RDO, modelo para baixar, controle de material, medição com retenção e como saber se a obra dá lucro.',
};
const trilha = (itens) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: itens.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })),
});

export const obrasSeoPages = [
  {
    path: '/obras', canonical: `${SITE}/obras/`, title: GUIA.seo, description: GUIA.descricao, image: IMAGEM,
    schemaType: 'CollectionPage', changeFrequency: 'monthly', priority: 0.8, lastModified: ATUALIZADO,
    jsonLd: [trilha([['Início', '/'], ['Guia de obras', '/obras/']])],
  },
  ...PAGINAS.map((p) => ({
    path: `/obras/${p.slug}`, canonical: `${SITE}/obras/${p.slug}/`, title: p.seo, description: p.descricao, image: IMAGEM,
    schemaType: 'WebPage', changeFrequency: 'monthly', priority: 0.75, lastModified: ATUALIZADO,
    openGraph: { type: 'article' },
    jsonLd: [
      {
        '@context': 'https://schema.org', '@type': 'Article', headline: p.titulo, description: p.descricao, inLanguage: 'pt-BR',
        image: IMAGEM, datePublished: ATUALIZADO, dateModified: ATUALIZADO, mainEntityOfPage: `${SITE}/obras/${p.slug}/`,
        author: { '@id': `${SITE}/#organization` }, publisher: { '@id': `${SITE}/#organization` },
      },
      trilha([['Início', '/'], ['Guia de obras', '/obras/'], [p.menu, `/obras/${p.slug}/`]]),
    ],
  })),
];
