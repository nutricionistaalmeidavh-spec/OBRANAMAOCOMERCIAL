import { Card } from './ui'
import OperationalSheetGrid, { type SheetColumn, type SheetRow } from './OperationalSheetGrid'
import { useAsync } from '../hooks/useAsync'
import { batchEditing } from '../utils/batch-editing'
import { parseBrDecimal } from '../utils/operational-sheet'

const COLUMNS: SheetColumn[] = [
  { key:'descricao', label:'Descrição', edit:true, width:240 },
  { key:'competencia', label:'Competência', edit:true },
  { key:'vencimento', label:'Vencimento', edit:true, kind:'date' },
  { key:'valor', label:'Valor (R$)', edit:true, kind:'money' },
  { key:'status', label:'Situação' },
  { key:'empresa_nome', label:'Empresa' },
  { key:'obra_nome', label:'Obra' },
  { key:'categoria_nome', label:'Categoria' },
  { key:'centro_custo', label:'Centro de custo' },
]

type Props = { type: string; period: string; accounts: any[]; companies: any[]; works: any[]; categories: any[]; onSaved: () => unknown; onOpen: (row: any) => void }

/** Várias contas de uma vez: editar, exportar e baixar o modelo. Só contas em aberto lançadas à mão aceitam edição. */
export function AccountsSheet({ type, period, accounts, companies, works, categories, onSaved, onOpen }: Props) {
  const storage = useAsync(() => window.fluxoDre.storage.moduleState('finance'), [])
  const rows: SheetRow[] = accounts.map(account => {
    const company = companies.find(item => item.id === account.empresa_id)
    const work = works.find(item => item.id === account.obra_id)
    return {
      ...account,
      valor: (Number(account.valor_centavos || 0) / 100).toFixed(2).replace('.', ','),
      empresa_nome: company?.nome_fantasia || company?.razao_social || '',
      obra_nome: work?.nome || '',
      categoria_nome: categories.find(item => item.id === account.categoria_id)?.nome || '',
      centro_custo: work?.centro_custo || '—',
    }
  })
  const commit = async (changed: SheetRow[]) => {
    const batch = changed.map(row => {
      const amount = parseBrDecimal(row.valor)
      if (amount === null || amount <= 0) throw new Error('O valor da conta deve ser maior que zero.')
      return { id:Number(row.id), updated_at:String(row.updated_at || ''), descricao:String(row.descricao || ''), competencia:String(row.competencia || ''), vencimento:String(row.vencimento || ''), valor_centavos:Math.round(amount * 100) }
    })
    await window.fluxoDre.operationalSheet.commit({ area:'financeiro', rows:batch })
    await onSaved()
  }
  const disabledReason = storage.data && !batchEditing(storage.data) ? 'Neste modo, edite as contas pelo formulário. A exportação continua disponível.' : undefined
  const title = type === 'pagar' ? 'Planilha de contas a pagar' : type === 'receber' ? 'Planilha de contas a receber' : 'Planilha de contas'
  return <Card className="accounts-sheet"><OperationalSheetGrid key={`${period}-${type}`} area="financeiro" title={title} rows={rows} columns={COLUMNS} importArea="financeiro" filename={`contas-${type}-${period}`} allowTemplate onCommit={commit} disabledReason={disabledReason} onRowAction={row => onOpen(accounts.find(item => item.id === Number(row.id)))} rowActionLabel="Abrir conta" canEditRow={row => ['pendente', 'vencido'].includes(String(row.status)) && !row.origem_tipo}/></Card>
}
