export const financialMargin = (result: number, revenue: number): number | null => revenue > 0 ? result / revenue * 100 : null
export function matchesNavigation(label: string, search: string) {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  return normalize(label).includes(normalize(search))
}
export function statusTone(value: string) {
  const status = String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll(' ', '_')
  const tones: Record<string, string> = {
    pago:'success', recebida:'success', recebido:'success', ativo:'success', ativa:'success', concluido:'success', concluida:'success', assinado:'success', assinada:'success',
    vencido:'danger', vencida:'danger', cancelado:'danger', cancelada:'danger', inativo:'danger', inativa:'danger',
    parcial:'warning', parcialmente_pago:'warning', parcialmente_recebido:'warning', pendente:'warning', rascunho:'warning', aberta:'warning', aberto:'warning', em_andamento:'warning',
  }
  return tones[status] || 'neutral'
}
const STATUS_LABELS: Record<string, string> = { concluida: 'Concluída', concluido: 'Concluído', nao_assinado: 'Não assinado', mao_de_obra: 'Mão de obra', servico: 'Serviço', saida: 'Saída', transferencia: 'Transferência', recebido_parcial: 'Recebido em parte', parcialmente_pago: 'Pago em parte', parcialmente_recebido: 'Recebido em parte' }
/** Texto do status para a tela: sem sublinhado, com acento e só a primeira letra maiúscula. */
export function statusLabel(value: string) {
  const text = String(value || '').trim()
  if (!text) return '—'
  const plain = text.replaceAll('_', ' ')
  return STATUS_LABELS[text.toLowerCase()] || plain.charAt(0).toLocaleUpperCase('pt-BR') + plain.slice(1)
}
const OPEN_ACCOUNT = ['pendente', 'vencido', 'parcialmente_pago', 'parcialmente_recebido', 'parcial']
/** Quanto ainda falta pagar ou receber da conta, já descontadas as baixas. */
export function accountOpenCents(row: any) {
  return OPEN_ACCOUNT.includes(row?.status) ? Math.max(0, Number(row.valor_centavos || 0) - Number(row.pago_centavos || 0)) : 0
}
/** Situação para a tela: passou do vencimento e ainda falta pagar, é vencida. A conta da folha segue a quinzena, não esta data. */
export function accountSituation(row: any, hoje: string): string {
  const late = accountOpenCents(row) > 0 && row.origem_tipo !== 'folha_pagamento' && Boolean(row.vencimento) && row.vencimento < hoje
  return late ? 'vencido' : String(row?.status || '')
}
export function matchesAccountStatus(status: string, filter: string) {
  return !filter || (filter === 'pendente' ? ['pendente', 'vencido', 'parcialmente_pago', 'parcialmente_recebido', 'parcial'].includes(status) : status === filter)
}
