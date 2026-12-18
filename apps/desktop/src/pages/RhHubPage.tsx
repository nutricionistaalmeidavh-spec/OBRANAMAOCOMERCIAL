import { useState } from 'react'
import EmployeeBatchDialog from './EmployeeBatchDialog'
import { BriefcaseBusiness, FileSpreadsheet, CalendarClock, FileArchive, ReceiptText, UsersRound, WalletCards } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, PageHeader } from '../components/ui'
import { ROUTES } from '../routes/registry'
import { RhMigrationNotice } from '../components/RhMigrationNotice'

const cards = [
  {to:ROUTES.rhEmployees,title:'Funcionários',description:'Consulte a equipe, cadastros ativos e dados dos colaboradores.',icon:UsersRound},
  {to:ROUTES.rhAdmissions,title:'Registro de funcionário',description:'Cadastre novos colaboradores ou atualize registros existentes.',icon:BriefcaseBusiness},
  {to:ROUTES.rhCompensation,title:'Cargos e remuneração',description:'Defina salário-base, benefícios por cargo e os valores que alimentam a folha.',icon:WalletCards},
  {to:ROUTES.rhPayroll,title:'Folha e pagamentos',description:'Revise valores fixos e variáveis e confirme pagamentos por competência.',icon:ReceiptText},
  {to:ROUTES.rhTime,title:'Folhas de ponto e recibos',description:'Revise marcações, gere documentos mensais, imprima e reimprima lotes.',icon:CalendarClock},
  {to:ROUTES.rhTemplates,title:'Modelos de documentos',description:'Gerencie os modelos, regras admissionais e kits de EPI por empresa e cargo.',icon:FileArchive},
]

export default function RhHubPage(){
  const [batchOpen, setBatchOpen] = useState(false)
  return <>
    <PageHeader title="RH" description="Gestão dos colaboradores, remuneração, folha, ponto e documentos trabalhistas em um único fluxo."/>
    <RhMigrationNotice/>
    <div className="artisys-rh-hub">
      {cards.map(({to,title,description,icon:Icon})=><Link to={to} key={to} className="rh-card-link"><Card className="artisys-rh-card">
        <div className="artisys-rh-card-body">
          <div className="artisys-rh-card-icon"><Icon size={20}/></div>
          <div className="artisys-rh-card-copy"><h2>{title}</h2><p>{description}</p></div>
        </div>
        <span className="artisys-rh-card-arrow" aria-hidden="true">›</span>
      </Card></Link>)}
      <button type="button" className="rh-card-link rh-batch-card" onClick={() => setBatchOpen(true)}>
        <Card className="artisys-rh-card">
          <div className="artisys-rh-card-body">
            <div className="artisys-rh-card-icon"><FileSpreadsheet size={20}/></div>
            <div className="artisys-rh-card-copy"><h2>Importação de funcionários em lote</h2><p>Baixe a planilha modelo, revise os dados e cadastre vários funcionários.</p></div>
          </div>
          <span className="artisys-rh-card-arrow" aria-hidden="true">›</span>
        </Card>
      </button>
    </div>
    {batchOpen && <EmployeeBatchDialog onClose={() => setBatchOpen(false)}/>}
  </>
}
