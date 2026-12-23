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
export function matchesAccountStatus(status: string, filter: string) {
  return !filter || (filter === 'pendente' ? ['pendente', 'vencido', 'parcialmente_pago', 'parcialmente_recebido', 'parcial'].includes(status) : status === filter)
}
