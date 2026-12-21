import * as React from 'react';
import type {PremiumContractClient} from './premium-contract-client';
import {useWorkContext} from '../../desktop/src/hooks/useWorkContext';
import TimeMatrixPanel from '../../desktop/src/components/TimeMatrixPanel';
import {PremiumMonthlyPanel} from './premium-monthly-panel';
type Row=Record<string,any>;
const fields=[['entrada','Entrada'],['intervalo_saida','Saída almoço'],['intervalo_entrada','Volta almoço'],['saida','Saída']] as const;
const types=['trabalho','falta','ferias','feriado','folga','afastado','sabado','domingo'];
export function PremiumTimePage({client}:{client:PremiumContractClient}){
 const {competencia}=useWorkContext();
 const [matrix,setMatrix]=React.useState(false),[people,setPeople]=React.useState<Row[]>([]),[employee,setEmployee]=React.useState(''),[context,setContext]=React.useState<Row|null>(null),[marks,setMarks]=React.useState<Row[]>([]),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[message,setMessage]=React.useState('');
 React.useEffect(()=>{(async()=>{const all:Row[]=[];for(let offset=0;;offset+=200){const page=await client.list('funcionarios',{status:'ativo',limit:200,offset}) as Row[];all.push(...page);if(page.length<200)break}setPeople(all.sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR')))})().catch(e=>setError(e.message))},[client]);
 const load=async()=>{if(!employee)return;const data=await client.timeGet({funcionario_id:Number(employee),competencia});setContext(data);
  const [year,month]=competencia.split('-').map(Number),days=new Date(year,month,0).getDate();
  setMarks(Array.from({length:days},(_,i)=>{const dataString=competencia+'-'+String(i+1).padStart(2,'0');return data.marks.find((row:Row)=>row.data===dataString)||{data:dataString,tipo:'',entrada:'',intervalo_saida:'',intervalo_entrada:'',saida:'',observacoes:''}}));
 };
 React.useEffect(()=>{let active=true;setContext(null);setMarks([]);setError('');if(employee){setBusy(true);load().catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setBusy(false)})}return()=>{active=false}},[employee,competencia,client]);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');setMessage('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 const update=(index:number,key:string,value:string)=>setMarks(old=>old.map((row,i)=>i===index?{...row,[key]:value}:row));
 const save=async()=>{if(!context)throw Error('Carregue a ficha.');const changed=marks.filter(row=>row.tipo);
  if(!changed.length)throw Error('Informe as marcações reais.');
  for(const row of changed)if(row.tipo==='trabalho'&&fields.some(([key])=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(row[key]||'')))throw Error('Complete os horários de '+row.data+'.');
  await client.timeSave({funcionario_id:Number(employee),competencia,marks:changed,expectedRevision:context.point.revision});await load();setMessage('Ficha de ponto salva.');
 };
 return <section className="premium-tools"><h1>Ficha de ponto</h1><p>Registre horários efetivamente realizados e ocorrências. Nenhuma marcação é inventada automaticamente.</p><div className="premium-tool-fields"><label>Funcionário<select value={employee} disabled={busy} onChange={e=>setEmployee(e.target.value)}><option value="">Selecione</option>{people.map(row=><option key={row.id} value={row.id}>{row.nome}</option>)}</select></label></div><button type="button" onClick={()=>setMatrix(value=>!value)}>{matrix?'Ocultar matriz da equipe':'Matriz mensal da equipe'}</button>{matrix&&<TimeMatrixPanel competencia={competencia} refresh={()=>{if(employee)void run(load)}}/>}<PremiumMonthlyPanel client={client} people={people} employee={employee} competencia={competencia}/>{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{context&&<><button disabled={busy} onClick={()=>void run(save)}>Salvar ficha</button><div className="table-wrap"><table className="data-table"><thead><tr><th>Dia</th><th>Ocorrência</th>{fields.map(([key,label])=><th key={key}>{label}</th>)}<th>Observações</th></tr></thead><tbody>{marks.map((row,i)=><tr key={row.data}><td>{row.data}</td><td><select value={row.tipo} disabled={busy} onChange={e=>update(i,'tipo',e.target.value)}><option value="">Sem registro</option>{types.map(type=><option key={type}>{type}</option>)}</select></td>{fields.map(([key])=><td key={key}><input type="time" value={row[key]||''} disabled={busy||row.tipo!=='trabalho'} onChange={e=>update(i,key,e.target.value)}/></td>)}<td><input value={row.observacoes||''} disabled={busy} onChange={e=>update(i,'observacoes',e.target.value)}/></td></tr>)}</tbody></table></div></>}</section>
}
