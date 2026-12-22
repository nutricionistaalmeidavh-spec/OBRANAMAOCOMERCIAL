import { Archive, Cloud, DatabaseBackup, FolderCog, FolderOpen, HardHat, MonitorSmartphone, Network, PanelsTopLeft, RefreshCw, RotateCcw, Settings2, Unplug, UserRound, UsersRound, Wrench } from 'lucide-react'
import * as React from 'react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAsync } from '../hooks/useAsync'
import SyncSettings from '../components/SyncSettings'
import SettingsAlerts from '../components/SettingsAlerts'
import WebDataSettings from '../components/WebDataSettings'
import AccountSwitcher from '../components/AccountSwitcher'
import StorageServerSettings from '../components/StorageServerSettings'
import TeamAccessSettings from '../components/TeamAccessSettings'
import UpdaterSettingsCard from '../components/UpdaterSettingsCard'
import { Button, Card, PageHeader } from '../components/ui'

const TABS=[
  {id:'conta',label:'Conta',icon:UserRound,description:'Quem está usando este computador e a ligação com a conta da empresa.'},
  {id:'web',label:'Web e celular',icon:MonitorSmartphone,description:'O que sai deste computador para o navegador e para o celular da equipe.'},
  {id:'computadores',label:'Computadores',icon:Network,description:'Use só neste computador ou compartilhe os mesmos dados com outros.'},
  {id:'equipe',label:'Equipe',icon:UsersRound,description:'Colaboradores, o que cada um pode ver e em quais computadores entra.'},
  {id:'arquivos',label:'Arquivos e backup',icon:Archive,description:'Onde ficam os documentos e as cópias de segurança.'},
  {id:'sistema',label:'Sistema',icon:Settings2,description:'Tipo de empresa, aparência, atualização e suporte.'}
] as const
type TabId=typeof TABS[number]['id']
// Links antigos apontam para um cartão; cada um abre a aba onde ele está agora.
const HASH_TAB:Record<string,TabId>={'#sync-settings':'web','#desktop-updater-settings':'sistema'}

function readTab(search:string,hash:string):TabId{
  const wanted=new URLSearchParams(search).get('aba')
  return HASH_TAB[hash]||TABS.find(tab=>tab.id===wanted)?.id||'conta'
}
// As abas continuam montadas: trocar de aba não interrompe uma configuração ou um envio em andamento.
function Panel({id,current,children}:{id:TabId;current:TabId;children:ReactNode}){
  const tab=TABS.find(item=>item.id===id)!
  return <section role="tabpanel" id={`settings-panel-${id}`} aria-labelledby={`settings-tab-${id}`} hidden={id!==current} className="settings-group">
    <p className="settings-panel-intro">{tab.description}</p>
    <div className="settings-group-grid">{children}</div>
  </section>
}

export default function SettingsPage(){
  const boot=useAsync(()=>window.fluxoDre.app.bootstrap(),[])
  const documentRootHealth=useAsync(()=>window.fluxoDre.documentos.rootStatus(),[])
  const online=useAsync(()=>window.fluxoDre.online.state(),[])
  const [message,setMessage]=useState('')
  const [onlineUrl,setOnlineUrl]=useState('')
  const location=useLocation(),navigate=useNavigate()
  const current=readTab(location.search,location.hash)
  const open=(id:TabId)=>{setMessage('');navigate({pathname:location.pathname,search:`?aba=${id}`},{replace:true})}
  useEffect(()=>{if(online.data?.baseUrl)setOnlineUrl(online.data.baseUrl)},[online.data?.baseUrl])

  useEffect(()=>{if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView?.({block:'start'})},[location.hash])
  const onTabKey=(event:React.KeyboardEvent)=>{
    const step=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0
    if(!step)return
    event.preventDefault()
    const next=TABS[(TABS.findIndex(tab=>tab.id===current)+step+TABS.length)%TABS.length].id
    open(next);document.getElementById(`settings-tab-${next}`)?.focus()
  }

  const saveOnlineUrl=async()=>{setMessage('Salvando endereço...');try{await window.fluxoDre.online.setBaseUrl(onlineUrl);await online.reload();setMessage('Endereço salvo. Se ele mudou, o vínculo anterior foi removido por segurança.')}catch(error:any){setMessage(error.message)}}
  const connectOnline=async()=>{setMessage('Abrindo autorização do Desktop no navegador...');try{await window.fluxoDre.online.start();await online.reload();setMessage('Autorize este computador no navegador e depois clique em Verificar autorização.')}catch(error:any){setMessage(error.message)}}
  const checkOnline=async()=>{setMessage('Verificando autorização...');try{const status=await window.fluxoDre.online.status();await online.reload();setMessage(status.linked?'Desktop vinculado com sucesso. Agora você pode testar a conexão online.':'A autorização ainda está pendente.')}catch(error:any){setMessage(error.message)}}
  const testOnline=async()=>{setMessage('Testando conexão online...');try{const session=await window.fluxoDre.online.session();setMessage(`Conexão online ativa${session?.company?.name?` — ${session.company.name}`:''}.`);await online.reload()}catch(error:any){setMessage(error.message)}}
  const disconnectOnline=async()=>{try{await window.fluxoDre.online.disconnect();await online.reload();window.location.reload()}catch(error:any){setMessage(error.message)}}
  const changeLayout=async(layout:'command-center'|'classic')=>{if(layout===boot.data?.layout)return;setMessage('Aplicando layout...');try{await window.fluxoDre.app.setLayout(layout);window.location.reload()}catch(error:any){setMessage(error.message)}}
  const action=async(fn:()=>Promise<any>,success:string)=>{setMessage('Processando...');try{const result=await fn();setMessage(result?success:'Operação cancelada.');await boot.reload()}catch(error:any){setMessage(error.message)}}

  return <div className="settings-page">
    <PageHeader title="Configurações"/>
    <div className="settings-tabs" role="tablist" aria-label="Assuntos das configurações" onKeyDown={onTabKey}>
      {TABS.map(({id,label,icon:Icon})=><button key={id} type="button" role="tab" id={`settings-tab-${id}`} aria-controls={`settings-panel-${id}`} aria-selected={id===current} tabIndex={id===current?0:-1} onClick={()=>open(id)}><Icon size={16} aria-hidden="true"/>{label}</button>)}
    </div>
    <SettingsAlerts hidden={current==='web'} onOpen={()=>open('web')}/>
    {message&&<div className="success-box settings-feedback" role="status">{message}</div>}

    <Panel id="conta" current={current}>
      <Card className="setting-card setting-card-full">
        <div className="setting-card-title"><Cloud size={21}/><h3>Este computador na conta da empresa</h3><span className={`status ${online.data?.linked?'status-success':''}`}>{online.data?.linked?'Vinculado':online.data?.pending?'Autorização pendente':'Não vinculado'}</span></div>
        <p>{online.data?.linked?'A licença, a equipe, o celular e a web funcionam por esta ligação.':online.data?.pending?'Autorize este computador na página que abriu no navegador e depois verifique aqui.':'Vincule para usar a licença, a equipe, o celular e a web. Seus dados continuam neste computador.'}</p>
        <div className="setting-actions">
          {!online.data?.linked&&!online.data?.pending&&<Button onClick={connectOnline}>Vincular computador</Button>}
          {online.data?.pending&&<Button icon={<RefreshCw size={15}/>} onClick={checkOnline}>Verificar autorização</Button>}
          {online.data?.linked&&<><Button variant="secondary" onClick={testOnline}>Testar conexão</Button><Button variant="ghost" icon={<Unplug size={15}/>} onClick={disconnectOnline}>Desconectar</Button></>}
        </div>
      </Card>
      <AccountSwitcher embedded/>
    </Panel>

    <Panel id="web" current={current}>
      <WebDataSettings/>
      <SyncSettings/>
    </Panel>

    <Panel id="computadores" current={current}><StorageServerSettings onMessage={setMessage}/></Panel>

    <Panel id="equipe" current={current}><TeamAccessSettings onMessage={setMessage}/></Panel>

    <Panel id="arquivos" current={current}>
      {documentRootHealth.data?.source==='server'?<Card className="setting-card setting-card-full">
        <div className="setting-card-title"><FolderCog size={21}/><h3>Documentos no servidor da empresa</h3></div>
        <div className="setting-card-copy"><p>Os documentos são compartilhados pelo computador principal. As cópias usadas para abrir arquivos ficam no cache local deste aplicativo.</p></div>
        <small className="path-text">{documentRootHealth.data.root}</small>
        {documentRootHealth.data.ready===false&&<div className="settings-feedback" role="alert">{documentRootHealth.data.message}</div>}
        <Button variant="secondary" onClick={()=>void documentRootHealth.reload()}>Verificar conexão</Button>
      </Card>:<>
      <Card className="setting-card setting-card-full">
        <div className="setting-card-title"><FolderCog size={21}/><h3>Pasta dos documentos</h3></div>
        <div className="setting-card-copy"><p className="path-text">{boot.data?.documentsPath||'Carregando localização...'}</p></div>
        <div className="setting-actions"><Button onClick={async()=>{setMessage('Verificando documentos registrados antes de alterar o local...');try{const result=await window.fluxoDre.documentos.chooseRoot();await documentRootHealth.reload();await boot.reload();setMessage(result?'Pasta atualizada com registros preservados.':'Alteração cancelada; arquivos e caminho anterior preservados.')}catch(error:any){setMessage(error.message||'Não foi possível alterar a pasta. Os registros foram preservados.')}}}>Escolher pasta</Button><Button variant="secondary" icon={<FolderOpen size={15}/>} onClick={()=>window.fluxoDre.documentos.openFolder()}>Abrir</Button></div>
        <small>Todas as empresas, colaboradores e subpastas são criados neste local. Se a unidade de rede estiver desligada, o sistema não troca automaticamente a origem dos arquivos.</small>
        {documentRootHealth.data?.ready===false&&<div className="settings-feedback" role="alert"><strong>Pasta indisponível.</strong> O sistema permanece acessível, mas documentos dessa origem precisam da conexão. Após reconectar a rede, clique em <Button variant="secondary" onClick={async()=>{try{const state=await window.fluxoDre.documentos.retryRoot();await documentRootHealth.reload();setMessage(state.ready?'Pasta reconectada com sucesso.':'Pasta continua indisponível. Verifique o compartilhamento e as permissões.')}catch(error:any){setMessage(error.message)}}}>Verificar novamente</Button>. A troca de pasta só será concluída se os documentos registrados forem validados.</div>}
      </Card>
      </>}
      <Card className="setting-card setting-card-compact"><DatabaseBackup size={21}/><div className="setting-card-copy"><h3>Criar cópia de segurança</h3><p>Salva uma cópia de todos os dados na pasta que você escolher.</p></div><Button onClick={()=>action(()=>window.fluxoDre.backup.create(),'Backup criado com sucesso.')}>Criar backup</Button></Card>
      <Card className="setting-card setting-card-compact"><RotateCcw size={21}/><div className="setting-card-copy"><h3>Restaurar uma cópia</h3><p>Volta os dados para uma cópia anterior. Antes, o sistema guarda uma cópia do estado atual.</p></div><Button variant="secondary" onClick={()=>action(()=>window.fluxoDre.backup.restore(),'Banco restaurado. Reinicie o aplicativo.')}>Restaurar</Button></Card>
    </Panel>

    <Panel id="sistema" current={current}>
      <Card className="setting-card setting-card-compact"><HardHat size={21}/><div className="setting-card-copy"><h3>Tipo de empresa</h3><p>{boot.data?.product?.edition==='empreiteira'?'Empreiteira: medições como receita e margem por etapa.':'Construtora: foco em custo, contratado, pago e saldo por etapa.'}</p></div><div className="setting-actions"><Button variant={boot.data?.product?.edition==='construtora'?'primary':'secondary'} onClick={()=>action(()=>window.fluxoDre.product.setEdition('construtora'),'Edição Construtora aplicada.')}>Construtora</Button><Button variant={boot.data?.product?.edition==='empreiteira'?'primary':'secondary'} onClick={()=>action(()=>window.fluxoDre.product.setEdition('empreiteira'),'Edição Empreiteira aplicada.')}>Empreiteira</Button></div></Card>
      <Card className="setting-card setting-card-compact"><PanelsTopLeft size={21}/><div className="setting-card-copy"><h3>Aparência</h3><p>{boot.data?.layout==='classic'?'Visual antigo, com o menu original.':'Menu compacto à esquerda, com foco na operação.'}</p></div><div className="setting-actions"><Button variant={boot.data?.layout!=='classic'?'primary':'secondary'} onClick={()=>changeLayout('command-center')}>Atual</Button><Button variant={boot.data?.layout==='classic'?'primary':'secondary'} onClick={()=>changeLayout('classic')}>Clássico</Button></div></Card>
      <UpdaterSettingsCard/>
      <details className="settings-support-tools">
        <summary><span><Wrench size={17}/><strong>Suporte</strong></span><small>Endereço do servidor, demonstração e informações técnicas</small></summary>
        <div className="settings-support-content">
          <div className="support-tool-row">
            <div><strong>Endereço do servidor online</strong><p>Só altere se o suporte pedir. Mudar o endereço remove o vínculo deste computador.</p>
              <div className="setting-inline-form"><input value={onlineUrl} onChange={e=>setOnlineUrl(e.target.value)} placeholder="https://seu-projeto.workers.dev" aria-label="Endereço do servidor online"/><Button variant="secondary" disabled={!onlineUrl.trim()||onlineUrl===online.data?.baseUrl} onClick={saveOnlineUrl}>Salvar endereço</Button></div>
            </div>
          </div>
          <div className="support-tool-row">
            <div><strong>Dados de demonstração</strong><p>Cria uma obra fictícia para treinamento e validação. Use somente quando você quiser adicionar dados de teste ao ambiente atual.</p></div>
            <Button variant="secondary" onClick={()=>action(()=>window.fluxoDre.demo.seed(),'Dados fictícios carregados. Abra Obras, Etapas ou Medições para visualizar.')}>Carregar demo</Button>
          </div>
          <div className="support-facts">
            <div><small>Versão</small><strong>{boot.data?.version||'1.0.0'}</strong></div>
            <div><small>Banco de dados</small><strong className="path-text">{boot.data?.databasePath}</strong></div>
          </div>
        </div>
      </details>
    </Panel>
  </div>
}
