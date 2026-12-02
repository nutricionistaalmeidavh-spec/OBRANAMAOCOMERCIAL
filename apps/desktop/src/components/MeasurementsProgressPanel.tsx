import HelpTip from './HelpTip'
import OperationalSheetGrid,{type SheetColumn,type SheetRow} from './OperationalSheetGrid'
import {Card} from './ui'
import {brl} from '../utils/format'

type Progress={items:any[];contracts:any[];competencia:string}
export default function MeasurementsProgressPanel({progress,obraId}:{progress:Progress;obraId:number}){
  const items:SheetRow[]=progress.items||[]
  const contracts:SheetRow[]=(progress.contracts||[]).map(c=>({...c,id:c.contrato_id}))
  const itemColumns:SheetColumn[]=[
    {key:'descricao',label:'Item do orçamento',width:240},
    {key:'unidade',label:'Unidade'},
    {key:'quantidade_prevista',label:'Quantidade orçada'},
    {key:'quantidade_periodo',label:'Medido no mês'},
    {key:'quantidade_acumulada',label:'Acumulado'},
    {key:'saldo_a_medir',label:'Saldo a medir'},
    {key:'valor_a_faturar',label:'Aprovado a faturar',value:row=>brl(Number(row.valor_a_faturar_centavos||0)),exportValue:row=>Number(row.valor_a_faturar_centavos||0)/100}
  ]
  const contractColumns:SheetColumn[]=[
    {key:'numero',label:'Contrato',width:200},
    {key:'total_contratado',label:'Contrato + aditivos aprovados',value:row=>brl(Number(row.total_contratado_centavos||0)),exportValue:row=>Number(row.total_contratado_centavos||0)/100},
    {key:'faturado',label:'Faturado',value:row=>brl(Number(row.faturado_centavos||0)),exportValue:row=>Number(row.faturado_centavos||0)/100},
    {key:'saldo_contratual',label:'Saldo contratual',value:row=>brl(Number(row.saldo_contratual_centavos||0)),exportValue:row=>Number(row.saldo_contratual_centavos||0)/100},
    {key:'aprovado_a_faturar',label:'Aprovado a faturar',value:row=>brl(Number(row.aprovado_a_faturar_centavos||0)),exportValue:row=>Number(row.aprovado_a_faturar_centavos||0)/100}
  ]
  return <div style={{marginTop:14,display:'grid',gap:14}}>
    <Card><div className="card-body"><div className="help-heading"><strong>Mapa de medição — {progress.competencia}</strong><HelpTip label="Como o saldo a medir é calculado" text="A quantidade do período, o acumulado e o saldo a medir vêm dos itens orçamentários e das medições não canceladas. O saldo contratual é calculado separadamente."/></div></div>
      <OperationalSheetGrid area="medicoes" title="Quantitativos e valores pendentes de faturamento" rows={items} columns={itemColumns} filename={'medicoes-itens-'+obraId} showImport={false}/>
    </Card>
    <Card><div className="card-body"><div className="help-heading"><strong>Saldo contratual por contrato</strong><HelpTip label="Como o saldo contratual é calculado" text="Some o valor do contrato e dos aditivos aprovados e desconte as medições faturadas ou recebidas. Medições aprovadas que aguardam faturamento aparecem separadamente."/></div></div>
      <OperationalSheetGrid area="medicoes" title="Contratos e faturamento" rows={contracts} columns={contractColumns} filename={'medicoes-contratos-'+obraId} showImport={false}/>
    </Card>
  </div>
}
