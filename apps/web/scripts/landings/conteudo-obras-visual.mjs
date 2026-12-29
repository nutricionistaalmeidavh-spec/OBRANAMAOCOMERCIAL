// Imagem de abertura de cada página do guia: gráfico da própria conta do texto ou tela real do sistema.
const MEDIA = '/sistemas/obra-na-mao-media';
const AZUL = '#0257e6', VERDE = '#12806a', LARANJA = '#c2410c', AMARELO = '#e0a100', CINZA = '#8b9bbd';

/** Barras na horizontal: [rótulo, valor escrito, começo %, largura %, cor]. */
const barras = (titulo, linhas, fim = '') => `<figure class="quadro"><figcaption>${titulo}</figcaption><ul class="barras">${linhas.map(([r, v, ini, larg, cor]) => `<li><span>${r}</span><b>${v}</b><i style="--ini:${ini}%;--larg:${larg}%;--cor:${cor}"></i></li>`).join('')}</ul>${fim ? `<p>${fim}</p>` : ''}</figure>`;
const tela = (arquivo, w, h, alt) => `<figure class="hero-shot"><img src="${arquivo}" width="${w}" height="${h}" alt="${alt}" fetchpriority="high" decoding="async"><figcaption>Tela real, dados de demonstração</figcaption></figure>`;

const curvaS = () => {
  const x = (m) => 40 + m * 86, y = (p) => 250 - p * 2.2;
  const linha = (v) => v.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p)}`).join('');
  const prev = [0, 8, 26, 48, 72, 90, 100], real = [0, 8, 22, 40, 59];
  return `<figure class="quadro"><figcaption>Curva S no fim do 4º mês</figcaption><svg viewBox="0 0 580 290" role="img" aria-label="No 4º mês, a obra deveria estar em 72% e está em 59%"><path d="M40 30H560M40 140H560M40 250H560" stroke="#dfe6f2" stroke-width="2"/><path d="${linha(prev)}" fill="none" stroke="${CINZA}" stroke-width="5" stroke-linejoin="round" stroke-dasharray="2 11" stroke-linecap="round"/><path d="${linha(real)}" fill="none" stroke="${AZUL}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="M${x(4)} ${y(72)}V${y(59)}" stroke="${LARANJA}" stroke-width="5"/><circle cx="${x(4)}" cy="${y(72)}" r="8" fill="${CINZA}"/><circle cx="${x(4)}" cy="${y(59)}" r="9" fill="${AZUL}"/><g font-size="19" font-weight="700" fill="#0a1734"><text x="${x(4) - 14}" y="${y(72) - 14}" text-anchor="end">Previsto 72%</text><text x="${x(4) + 16}" y="${y(59) + 24}">Realizado 59%</text></g><g font-size="16" fill="#3c4866" text-anchor="middle">${[1, 2, 3, 4, 5, 6].map((m) => `<text x="${x(m)}" y="278">${m}º</text>`).join('')}</g></svg><p>Faltam 13 pontos para voltar ao plano.</p></figure>`;
};

const caixa = () => {
  const s = [['1ª', 7000, 'R$ 7.000'], ['2ª', -2500, '− R$ 2.500'], ['3ª', 19220, 'R$ 19.220'], ['4ª', 7220, 'R$ 7.220']];
  const e = 190 / 20000, z = 215;
  return `<figure class="quadro"><figcaption>Saldo no fim de cada semana</figcaption><svg viewBox="0 0 560 300" role="img" aria-label="Saldo de R$ 7.000, falta de R$ 2.500 na segunda semana, depois R$ 19.220 e R$ 7.220">${s.map(([n, v, t], i) => { const h = Math.abs(v) * e, x = 26 + i * 134; return `<rect x="${x}" y="${v > 0 ? z - h : z}" width="104" height="${h}" rx="8" fill="${v > 0 ? VERDE : LARANJA}"/><text x="${x + 52}" y="${v > 0 ? z - h - 12 : z + h + 24}" text-anchor="middle" font-size="19" font-weight="800" fill="${v > 0 ? '#0a1734' : LARANJA}">${t}</text><text x="${x + 52}" y="290" text-anchor="middle" font-size="17" fill="#3c4866">${n} semana</text>`; }).join('')}<path d="M10 ${z}H550" stroke="#0a1734" stroke-width="2.5"/></svg><p>O mês fecha no azul, mas falta dinheiro na segunda semana.</p></figure>`;
};

const prumada = () => {
  const andares = [['5º', 'Laje não liberada', LARANJA, 0], ['4º', 'Em teste', AMARELO, 1], ['3º', 'Testado e liberado', VERDE, 1], ['2º', 'Fechado', VERDE, 1]];
  return `<figure class="quadro"><figcaption>Prumada AF-02, por pavimento</figcaption><svg viewBox="0 0 560 330" role="img" aria-label="Prumada AF-02: 2º pavimento fechado, 3º testado e liberado, 4º em teste e 5º com a laje não liberada">${andares.map(([n, t, c, feito], i) => { const y = 14 + i * 78; return `<rect x="6" y="${y}" width="548" height="70" rx="10" fill="#f1f5fc"/><text x="24" y="${y + 43}" font-size="22" font-weight="800" fill="#0a1734">${n}</text>${feito ? `<path d="M110 ${y + 35}H250M180 ${y + 35}V${y + 56}M250 ${y + 35}V${y + 56}" fill="none" stroke="${AZUL}" stroke-width="7" stroke-linecap="round"/>` : `<path d="M110 ${y + 35}H250" fill="none" stroke="${CINZA}" stroke-width="5" stroke-dasharray="3 12" stroke-linecap="round"/>`}<circle cx="296" cy="${y + 35}" r="9" fill="${c}"/><text x="316" y="${y + 42}" font-size="20" font-weight="700" fill="#0a1734">${t}</text>`; }).join('')}<path d="M110 326V127" stroke="${AZUL}" stroke-width="13" stroke-linecap="round"/></svg><p>Cada pavimento com o próprio registro, teste e foto.</p></figure>`;
};

const linhaDoTempo = () => `<figure class="quadro"><figcaption>O caminho do Livro de Ordem</figcaption><ol class="tempo"><li><b>2017</b><span>Resolução 1.094 exige o Livro de Ordem</span></li><li><b>2018</b><span>Passa a valer para a CAT de obras novas</span></li><li class="fim"><b>2023</b><span>Confea revoga a resolução</span></li></ol><p>O contrato e o edital ainda podem exigir o diário.</p></figure>`;

/** Cor do painel por assunto, como na página inicial. */
export const TONS = { registrar: 'azul', planejar: 'areia', comprar: 'amarelo', receber: 'verde' };
export const VISUAL = {
  'como-preencher-rdo': ['registrar', () => tela(`${MEDIA}/rdo-zoom.webp`, 1847, 1005, 'Diário de obra do Obra na Mão, com data, etapa, clima, atividades e situação')],
  'modelo-de-rdo': ['registrar', () => `<figure class="folha"><img src="/obras-arquivos/modelo-rdo.webp" width="900" height="1273" alt="Primeira página do modelo de RDO preenchida com um dia de exemplo" fetchpriority="high" decoding="async"></figure>`],
  'rdo-e-obrigatorio': ['registrar', linhaDoTempo],
  'rdo-instalacao-hidraulica': ['registrar', prumada],
  'orcamento-de-obra': ['planejar', () => barras('Do custo ao preço', [['Custo direto', 'R$ 90.000', 0, 77.4, AZUL], ['Escritório e riscos', 'R$ 7.263', 77.4, 6.2, AMARELO], ['Lucro', 'R$ 9.726', 83.6, 8.4, VERDE], ['Impostos', 'R$ 9.303', 92, 8, LARANJA]], 'Preço final: <strong>R$ 116.293</strong>, com BDI de 29,2%.')],
  'cronograma-de-obra': ['planejar', curvaS],
  'aditivo-de-obra': ['planejar', () => barras('O contrato depois das mudanças', [['Contrato original', 'R$ 120.000', 0, 92.6, AZUL], ['24 pontos a mais', '+ R$ 9.600', 92.6, 7.4, VERDE], ['Um banheiro a menos', '− R$ 3.200', 97.5, 2.5, LARANJA], ['Contrato atual', 'R$ 126.400', 0, 97.5, '#0a1734']])],
  'compras-para-obra': ['comprar', () => barras('Total da compra, com frete', [['Fornecedor A', 'R$ 2.070,00', 0, 95.1, CINZA], ['Fornecedor B, a barra mais barata', 'R$ 2.175,60', 0, 100, LARANJA], ['Fornecedor C, a barra mais cara', 'R$ 1.965,60', 0, 90.3, VERDE]], 'O preço da unidade não decide sozinho.')],
  'controle-de-material': ['comprar', () => barras('Tubo de 25 mm, em metros', [['Recebido', '360 m', 0, 100, CINZA], ['Saiu do estoque', '310 m', 0, 86.1, AZUL], ['Instalado', '270 m', 0, 75, VERDE], ['Diferença para explicar', '40 m', 75, 11.1, LARANJA]])],
  'medicao-de-obra': ['receber', () => barras('Da medição ao dinheiro na conta', [['Valor bruto', 'R$ 33.600', 0, 100, AZUL], ['Retenção contratual', '− R$ 1.680', 95, 5, AMARELO], ['INSS retido', '− R$ 2.200', 88.5, 6.5, LARANJA], ['A receber', 'R$ 29.720', 0, 88.5, VERDE]])],
  'fluxo-de-caixa-da-obra': ['receber', caixa],
  'lucro-da-obra': ['receber', () => barras('Resultado com 50% da obra', [['Previsto', 'R$ 7.200', 0, 100, CINZA], ['Realizado', 'R$ 2.200', 0, 30.6, LARANJA]], 'A obra ainda dá lucro, mas já perdeu <strong>R$ 5.000</strong> do plano.')],
};
const TELAS = {
  rdo: ['rdo-zoom', 1847, 1005, 'Lista do diário de obra'], estoque: ['estoque-zoom', 1847, 816, 'Estoque com entradas, saídas e saldo por obra'],
  dre: ['dre-zoom', 1847, 864, 'DRE com receitas e despesas'], contas: ['contas-zoom', 1615, 891, 'Contas a pagar com vencimento, situação e valor'], caixa: ['caixa-zoom', 927, 643, 'Caixa dos próximos 30 dias, com o dia de menor saldo'], obras: ['obras-zoom', 970, 915, 'Obras com contrato, prazo e avanço físico'], painel: ['painel-zoom', 1615, 931, 'Painel com contas vencidas, caixa e resultado do mês'],
};
const TELA_DE = { 'controle-de-material': 'estoque', 'compras-para-obra': 'contas', 'lucro-da-obra': 'dre', 'cronograma-de-obra': 'obras', 'aditivo-de-obra': 'obras', 'medicao-de-obra': 'obras', 'fluxo-de-caixa-da-obra': 'caixa', 'orcamento-de-obra': 'painel' };
export const telaDoSistema = (slug) => {
  const [arq, w, h, alt] = TELAS[TELA_DE[slug] || (slug ? 'rdo' : 'painel')];
  return `<img src="${MEDIA}/${arq}.webp" width="${w}" height="${h}" loading="lazy" decoding="async" alt="${alt}, tela real do Obra na Mão com dados de demonstração">`;
};
