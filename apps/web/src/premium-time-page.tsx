import * as React from 'react';
import type {PremiumContractClient} from './premium-contract-client';
import {useWorkContext} from '../../desktop/src/hooks/useWorkContext';
import TimeMatrixPanel from '../../desktop/src/components/TimeMatrixPanel';
import FieldInboxCard from '../../desktop/src/components/FieldInboxCard';
import {PremiumMonthlyPanel} from './premium-monthly-panel';
import {fillFromSchedule,invalidRow,monthRows,rowHours,SCHEDULE_NOTE} from './premium-time-fill';
type Row=Record<string,any>;
const fields=[['entrada','Entrada'],['intervalo_saida','Saída almoço'],['intervalo_entrada','Volta almoço'],['saida','Saída']] as const;
const types:Record<string,string>={trabalho:'Trabalho',falta:'Falta',ferias:'Férias',feriado:'Feriado',folga:'Folga',afastado:'Afastado',sabado:'Sábado',domingo:'Domingo'};
const localToday=()=>{const now=new Date();return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const weekday=(date:string)=>new Date(date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short'}).replace('.','');
const hours=(value:number)=>Math.floor(value)+'h'+String(Math.round((value%1)*60)).padStart(2,'0');
export function PremiumTimePage({client}:{client:PremiumContractClient}){
 const {competencia}=useWorkContext();
 const [people,setPeople]=React.useState<Row[]>([]),[roles,setRoles]=React.useState<Row[]>([]),[search,setSearch]=React.useState(''),[matrix,setMatrix]=React.useState(false),[employee,setEmployee]=React.useState(''),[context,setContext]=React.useState<Row|null>(null),[marks,setMarks]=React.useState<Row[]>([]),[dirty,setDirty]=React.useState(false),[team,setTeam]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[message,setMessage]=React.useState('');
 const all=React.useCallback(async(table:string,filter:Row={})=>{const rows:Row[]=[];for(let offset=0;;offset+=200){const page=await client.list(table as any,{...filter,limit:200,offset}) as Row[];rows.push(...page);if(page.length<200)return rows}},[client]);
 React.useEffect(()=>{Promise.all([all('funcionarios',{status:'ativo'}),all('cargos')]).then(([rows,cargos])=>{setPeople(rows.sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR')));setRoles(cargos)}).catch(e=>setError(e.message))},[all]);
 const load=async()=>{if(!employee)return;const data:any=await client.timeGet({funcionario_id:Number(employee),competencia});setContext(data);setMarks(monthRows(competencia,data.marks));setDirty(false)};
 React.useEffect(()=>{let active=true;setContext(null);setMarks([]);setDirty(false);setError('');setMessage('');if(employee){setBusy(true);load().catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setBusy(false)})}return()=>{active=false}},[employee,competencia,client]);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setError('');setMessage('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 const roleName=(row?:Row|null)=>roles.find(item=>item.id===row?.cargo_id)?.nome||'Sem cargo';
 const selected=people.find(row=>row.id===Number(employee));
 const term=search.trim().toLocaleLowerCase('pt-BR'),digits=term.replace(/\D/g,'');
 const visible=people.filter(row=>!term||row.id===Number(employee)||String(row.nome).toLocaleLowerCase('pt-BR').includes(term)||(digits&&String(row.cpf||'').replace(/\D/g,'').includes(digits)));
 const update=(index:number,key:string,value:string)=>{setDirty(true);setMarks(old=>old.map((row,i)=>{
  if(i!==index)return row;
  const next={...row,[key]:value};
  // Horário corrigido pela pessoa deixa de ser a jornada prevista.
  if(key!=='observacoes'&&next.observacoes===SCHEDULE_NOTE)next.observacoes='';
  return key==='tipo'&&value!=='trabalho'?{...next,entrada:'',intervalo_saida:'',intervalo_entrada:'',saida:''}:next;
 }))};
 const save=async()=>{
  const changed=marks.filter(row=>row.tipo),bad=changed.find(invalidRow);
  if(!changed.length)throw Error('Informe ao menos um dia.');
  if(bad)throw Error('Confira os horários do dia '+bad.data.split('-').reverse().join('/')+'.');
  await client.timeSave({funcionario_id:Number(employee),competencia,marks:changed,expectedRevision:context!.point.revision});await load();setMessage('Ficha de ponto salva.');
 };
 const fill=async()=>{const result=fillFromSchedule(marks,context!.point,localToday(),selected?.admissao);setMarks(result.rows);if(result.filled)setDirty(true);setMessage(result.filled?result.filled+' dia(s) completados. Confira faltas, feriados e horas extras antes de salvar.':'Não há dias sem registro até hoje.')};
 const fillTeam=async()=>{
  let done=0;const failed:string[]=[];
  for(const [index,person] of people.entries()){
   setMessage('Completando '+(index+1)+' de '+people.length+'…');
   try{const data:any=await client.timeGet({funcionario_id:person.id,competencia}),before=monthRows(competencia,data.marks),result=fillFromSchedule(before,data.point,localToday(),person.admissao);
    if(result.filled){await client.timeSave({funcionario_id:person.id,competencia,marks:result.rows.filter((row,i)=>row!==before[i]),expectedRevision:data.point.revision});done++}}
   catch(e){failed.push(person.nome+': '+(e as Error).message)}
  }
  setTeam(false);await load();setMessage(done+' ficha(s) completadas com a jornada prevista.');if(failed.length)setError(failed.join(' · '));
 };
 const worked=marks.reduce((sum,row)=>sum+rowHours(row),0),missing=marks.filter(row=>!row.tipo&&row.data<=localToday()).length,absences=marks.filter(row=>row.tipo==='falta').length;
 return <section className="premium-tools"><h1>Folhas de ponto</h1><p>Registre os horários e as ocorrências do mês e gere as fichas e os recibos.</p>
 <FieldInboxCard/>
 <div className="premium-tool-fields"><label>Buscar por nome ou CPF<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label><label>Funcionário<select value={employee} disabled={busy} onChange={e=>{if(!dirty||window.confirm('Há alterações não salvas nesta ficha. Trocar mesmo assim?'))setEmployee(e.target.value)}}><option value="">Selecione ({visible.length})</option>{visible.map(row=><option key={row.id} value={row.id}>{row.nome} · {roleName(row)}</option>)}</select></label></div>
 <button type="button" onClick={()=>setMatrix(value=>!value)}>{matrix?'Ocultar matriz da equipe':'Matriz mensal da equipe'}</button><button type="button" disabled={busy||!people.length} onClick={()=>setTeam(true)}>Completar equipe pela jornada prevista</button>
 {team&&<div role="group" aria-label="Confirmar equipe"><h3>Completar as fichas de {people.length} funcionário(s)?</h3><p>Só os dias sem registro até hoje serão gravados, com o horário contratado de cada um e a observação “{SCHEDULE_NOTE}”. Faltas, feriados e horas extras continuam por sua conta.</p><button type="button" disabled={busy} onClick={()=>setTeam(false)}>Cancelar</button><button type="button" disabled={busy} onClick={()=>void run(fillTeam)}>Completar {people.length} ficha(s)</button></div>}
 {matrix&&<TimeMatrixPanel competencia={competencia} refresh={()=>{if(employee)void run(load)}}/>}
 <PremiumMonthlyPanel client={client} people={people} employee={employee} competencia={competencia} blocked={dirty}/>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {context&&<section aria-label="Marcações do mês"><h2>{selected?.nome||'Marcações do mês'}</h2>
  <p>CPF {selected?.cpf||'não informado'} · {roleName(selected)} · Jornada prevista {context.point.jornada_inicio} às {context.point.intervalo_inicio} e {context.point.intervalo_fim} às {context.point.jornada_fim}</p>
  <p><strong>{hours(worked)}</strong> trabalhadas · {absences} falta(s) · {missing} dia(s) sem registro até hoje{dirty?' · alterações não salvas':''}</p>
  <button type="button" disabled={busy||!missing} onClick={()=>void run(fill)}>Completar pela jornada prevista</button><button type="submit" disabled={busy||!dirty} onClick={()=>void run(save)}>Salvar ficha</button>
  <div className="table-wrap"><table className="data-table premium-time-table"><thead><tr><th>Dia</th><th>Ocorrência</th>{fields.map(([key,label])=><th key={key}>{label}</th>)}<th>Horas</th><th>Observações</th></tr></thead><tbody>{marks.map((row,i)=>{const label='Dia '+row.data.slice(-2);return <tr key={row.data} className={row.tipo&&row.tipo!=='trabalho'?'non-workday':''}><td><strong>{row.data.slice(-2)}</strong> {weekday(row.data)}</td><td><select aria-label={label+' ocorrência'} value={row.tipo} disabled={busy} onChange={e=>update(i,'tipo',e.target.value)}><option value="" disabled={!!row.id}>Sem registro</option>{Object.entries(types).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></td>{fields.map(([key,text])=><td key={key}><input aria-label={label+' '+text} type="time" value={row[key]||''} disabled={busy||row.tipo!=='trabalho'} onChange={e=>update(i,key,e.target.value)}/></td>)}<td>{row.tipo==='trabalho'?invalidRow(row)?'Conferir':hours(rowHours(row)):'—'}</td><td><input aria-label={label+' observações'} value={row.observacoes||''} disabled={busy} onChange={e=>update(i,'observacoes',e.target.value)}/></td></tr>})}</tbody></table></div></section>}
 </section>;
}
