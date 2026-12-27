/** Página do Agente Vendas: a conversa do topo, os dois gráficos e as telas reais (confeitaria fictícia).
 *  O movimento fica em public/movimento.js; aqui está o estado final, que aparece mesmo sem JavaScript. */
const TELAS = '../agente-vendas-telas/';

/** Uma encomenda feita com a loja fechada. */
export const CONVERSA = `<div class="papo" data-mov="papo" role="img" aria-label="Exemplo de conversa às 21h14, com a loja fechada: a cliente pergunta do bolo de cenoura, a IA responde o preço de R$ 68,00 com foto, e o pedido para sexta fica anotado para a equipe">
<p><img src="${TELAS}bolo.webp" width="520" height="312" alt="">Doce Esquina <span>21h14, loja fechada</span></p>
<ol><li>Tem bolo de cenoura?</li><li class="ia"><img src="${TELAS}bolo.webp" width="520" height="312" alt="">Tem sim! Sai R$&nbsp;68,00 e serve 12 pessoas.</li><li>Quero um para sexta</li><li class="ia">Anotei! A equipe confirma assim que abrir.</li></ol>
<dl><dt>Pedidos anotados hoje</dt><dd data-de="4" data-ate="5">5</dd></dl></div>`;

/** Mensagens por hora de um dia de exemplo. A loja abre às 9h e fecha às 19h. */
const HORAS = [[8, 2], [9, 4], [10, 6], [11, 7], [12, 8], [13, 5], [14, 5], [15, 6], [16, 7], [17, 8], [18, 9], [19, 10], [20, 12], [21, 9], [22, 6], [23, 3]];
const fechada = h => h < 9 || h >= 19;
const total = HORAS.reduce((s, [, n]) => s + n, 0);
const foraDoHorario = HORAS.reduce((s, [h, n]) => s + (fechada(h) ? n : 0), 0);
const HORARIOS = `<div class="horas" data-mov="horas" role="img" aria-label="Exemplo de um dia: de ${total} mensagens, ${foraDoHorario} chegaram com a loja fechada, quase todas depois das 19h">
<p><b data-ate="${foraDoHorario}">${foraDoHorario}</b> de ${total} mensagens chegaram com a loja fechada</p>
<div>${HORAS.map(([h, n]) => `<i${fechada(h) ? ' class="fora"' : ''} data-n="${fechada(h) ? n : 0}" style="--v:${(n / 12).toFixed(3)}"><span>${h % 3 === 0 ? h + 'h' : ''}</span></i>`).join('')}</div>
<ul><li>Loja aberta</li><li class="fora">Loja fechada, a IA responde</li></ul></div>`;

/** A trava de gastos parando antes do fim da faixa grátis da Meta. */
const COTA = `<div class="cota" data-mov="cota" role="img" aria-label="A trava para em 950 das 1.000 respostas grátis do mês">
<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50"/><circle class="uso" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="95 100"/></svg>
<p><b data-ate="950">950</b><span>de 1.000 grátis</span></p>
<strong><svg viewBox="0 0 24 24" aria-hidden="true"><path class="arco" d="M7.5 11V8a4.5 4.5 0 0 1 9 0v3"/><rect x="5" y="11" width="14" height="9.5" rx="2.5"/></svg>Trava ligada</strong></div>`;

const CARTOES = [
  ['conversa', 'Responde com foto e preço', 'A IA usa os produtos que você cadastrou. Você acompanha tudo e assume a conversa quando quiser.', 'Conversa no Agente Vendas com a IA enviando foto e preço do bolo de cenoura', ' nutriway-larga'],
  ['', 'Atende depois que a loja fecha', 'A IA avisa que a loja está fechada, diz quando abre e adianta o pedido.', HORARIOS, 'agente-horas'],
  ['sugestoes', 'Prefere responder você mesmo?', 'No plano Sugestões, a IA escreve o rascunho e avisa o que conferir. Só vai se você enviar.', 'Rascunho de resposta escrito pela IA, com os botões Outra, Copiar e Usar'],
  ['avaliacao', 'Veja quem ficou sem resposta', 'A IA lê os últimos 30 dias e mostra quem esperou, quem quase comprou e o que falta cadastrar.', 'Avaliação das conversas com clientes sem resposta e que quase compraram'],
  ['leads', 'Quem quer comprar vai para uma lista', 'Nome, telefone e o que a pessoa pediu, prontos para você chamar.', 'Lista de clientes que pediram para comprar'],
  ['produtos', 'Seus produtos com foto e preço', 'Mudou o valor? Troque aqui e a IA já responde com o novo.', 'Lista de produtos da confeitaria com fotos e preços'],
  ['', 'Trava para não passar do grátis', 'Já vem ligada e interrompe o envio antes de acabarem as respostas grátis do mês.', COTA, 'agente-cota'],
  ['horarios', 'Horário, entrega e pagamento', 'Preencha uma vez. É com isso que a IA responde.', 'Tela com o horário de funcionamento por dia da semana'],
  ['perfil', 'O perfil da loja em dia', 'Foto, descrição, endereço e site do WhatsApp, direto do painel.', 'Tela do perfil da loja no WhatsApp'],
];
export function renderAgenteTelas(escapeHtml) {
  return `<section class="nutriway-telas agente-telas" id="telas" aria-labelledby="telas-title">
    <h2 id="telas-title">Da primeira mensagem ao pedido anotado</h2>
    <div>${CARTOES.map(([nome, titulo, texto, conteudo, classe = '']) => {
    const legenda = `<figcaption><strong>${escapeHtml(titulo)}</strong><span>${escapeHtml(texto)}</span></figcaption>`;
    return nome
      ? `<figure class="nutriway-tela clinica-tela${classe}"><img src="${TELAS}${nome}.webp" width="1366" height="820" alt="${escapeHtml(conteudo)}" loading="lazy" decoding="async">${legenda}</figure>`
      : `<figure class="nutriway-tela clinica-mes ${classe}"><div>${conteudo}</div>${legenda}</figure>`;
  }).join('')}</div>
    <p>Telas reais do Agente Vendas, com loja e clientes fictícios. Os números dos gráficos são exemplos.</p>
  </section>`;
}
