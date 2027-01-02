import {canAct} from '../../desktop/src/utils/teamAccess'
import * as React from 'react';
import type {PremiumContractClient} from './premium-contract-client';
import {useWorkContext} from '../../desktop/src/hooks/useWorkContext';
import {Save,Table2,UsersRound} from 'lucide-react';
import {Button,Card,Empty,Field,Modal,PageHeader,SearchInput} from '../../desktop/src/components/ui';
import {Feedback} from './premium-ui';
import TimeMatrixPanel from '../../desktop/src/components/TimeMatrixPanel';
import {admittedIn,beforeAdmission} from '../../desktop/src/utils/admission';
import FieldInboxCard from '../../desktop/src/components/FieldInboxCard';
import {PremiumMonthlyPanel} from './premium-monthly-panel';
import {suggestMonth,AUTO_NOTE,fillFromSchedule,invalidRow,monthRows,rowHours,SCHEDULE_NOTE} from './premium-time-fill';
type Row=Record<string,any>;
const fields=[['entrada','Entrada'],['intervalo_saida','Saída almoço'],['intervalo_entrada','Retorno almoço'],['saida','Saída']] as const;
const types:Record<string,string>={trabalho:'Trabalho',falta:'Falta',ferias:'Férias',feriado:'Feriado',folga:'Folga',afastado:'Afastado',sabado:'Sábado',domingo:'Domingo'};
const localToday=()=>{const now=new Date();return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const weekday=(date:string)=>new Date(date+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short'}).replace('.','');
const hours=(value:number)=>Math.floor(value)+'h'+String(Math.round((value%1)*60)).padStart(2,'0');
export function PremiumTimePage({client}:{client:PremiumContractClient}){
 const {competencia}=useWorkContext();
 return <TimeEditor key={competencia} competencia={competencia} client={client}/>;
}
function TimeEditor({client,competencia}:{client:PremiumContractClient;competencia:string}){
 const [expanded,setExpanded]=React.useState(true);
 const request=React.useRef(0);
 const [people,setPeople]=React.useState<Row[]>([]),[roles,setRoles]=React.useState<Row[]>([]),[search,setSearch]=React.useState(''),[matrix,setMatrix]=React.useState(false),[employee,setEmployee]=React.useState(''),[context,setContext]=React.useState<Row|null>(null),[marks,setMarks]=React.useState<Row[]>([]),[dirty,setDirty]=React.useState(false),[team,setTeam]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[message,setMessage]=React.useState('');
 const all=React.useCallback(async(table:string,filter:Row={})=>{const rows:Row[]=[];for(let offset=0;;offset+=200){const page=await client.list(table as any,{...filter,limit:200,offset}) as Row[];rows.push(...page);if(page.length<200)return rows}},[client]);
 React.useEffect(()=>{Promise.all([all('funcionarios').then(rows=>rows.filter(row=>!row.deleted_at&&String(row.status||'').trim().toLowerCase()==='ativo'&&admittedIn(row,competencia))),client.scoped?Promise.resolve([]):all('cargos')]).then(([rows,cargos])=>{setPeople(rows.sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR')));setRoles(cargos)}).catch(e=>setError(e.message))},[all,competencia]);
 const load=async()=>{if(!employee)return;const id=++request.current;const data:any=await client.timeGet({funcionario_id:Number(employee),competencia});if(id!==request.current)return;setContext(data);setMarks(monthRows(competencia,data.marks));setDirty(false)};
 React.useEffect(()=>{let active=true;setContext(null);setMarks([]);setDirty(false);setError('');setMessage('');if(employee){setBusy(true);load().catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setBusy(false)})}return()=>{active=false;request.current++}},[employee,competencia,client]);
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
  if(key==='tipo'){
   if(next.observacoes===types[row.tipo]||next.observacoes===AUTO_NOTE)next.observacoes='';
   if(value!=='trabalho')return {...next,entrada:'',intervalo_saida:'',intervalo_entrada:'',saida:'',observacoes:next.observacoes||types[value]||''};
  }
  return next;
 }))};
 const save=async()=>{
  const changed=marks.filter(row=>row.tipo&&!beforeAdmission(selected,row.data)),bad=changed.find(invalidRow);
  if(!changed.length)throw Error('Informe ao menos um dia.');
  if(bad)throw Error('Confira os horários do dia '+bad.data.split('-').reverse().join('/')+'.');
  if(changed.some(row=>row.observacoes===AUTO_NOTE)&&!window.confirm('Os horários sugeridos variam em até 7 minutos e não são batidas coletadas. Você conferiu os horários com os registros reais antes de salvar?'))return;
  await client.timeSave({funcionario_id:Number(employee),competencia,marks:changed,expectedRevision:context!.point.revision});await load();setMessage('Ficha de ponto salva.');
 };
 const fill=async()=>{const result=fillFromSchedule(marks,context!.point,localToday(),selected?.admissao);setMarks(result.rows);if(result.filled)setDirty(true);setMessage(result.filled?result.filled+' dia(s) completados. Confira faltas, feriados e horas extras antes de salvar.':'Não há dias sem registro até hoje.')};
 const autoFill=async()=>{
  const result=await suggestMonth(marks,context!.point,Number(employee),selected?.admissao);
  setExpanded(true);
  if(result.filled){setMarks(result.rows);setDirty(true)}
  setMessage(result.filled?'Confira as sugestões do mês com as batidas reais e ajuste as exceções antes de salvar.':'Não há dias disponíveis para preencher.');
 };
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
 const worked=marks.reduce((sum,row)=>sum+(beforeAdmission(selected,row.data)?0:rowHours(row)),0),missing=marks.filter(row=>!row.tipo&&!beforeAdmission(selected,row.data)&&row.data<=localToday()).length,absences=marks.filter(row=>row.tipo==='falta'&&!beforeAdmission(selected,row.data)).length;
 return <section className="premium-page"><PageHeader title="Folhas de ponto" description="Registre os horários e as ocorrências do mês e gere as fichas e os recibos." actions={<><Button variant="secondary" icon={<Table2 size={16}/>} aria-expanded={matrix} onClick={()=>setMatrix(value=>!value)}>{matrix?'Ocultar matriz da equipe':'Matriz mensal da equipe'}</Button>{canAct('rh','edit') && <Button variant="secondary" icon={<UsersRound size={16}/>} disabled={busy||dirty||!people.length} onClick={()=>setTeam(true)}>Completar equipe pela jornada prevista</Button>}</>}/>
 <FieldInboxCard/>
 <Feedback error={error} message={message}/>
 {matrix&&<TimeMatrixPanel competencia={competencia} refresh={()=>{if(employee&&!dirty)void run(load)}}/>}
 <Card><div className="card-header"><div><h2>Ficha do funcionário</h2><span>Um mês por vez, dia a dia</span></div>{context&&(canAct('rh','edit') ? <Button icon={<Save size={16}/>} disabled={busy||!dirty} onClick={()=>void run(save)}>Salvar ficha</Button> : null)}</div>
  <div className="stock-toolbar"><SearchInput label="Buscar por nome ou CPF" placeholder="Buscar por nome ou CPF" value={search} onChange={setSearch}/><Field label="Funcionário"><select aria-label="Funcionário" value={employee} disabled={busy} onChange={e=>{if(!dirty||window.confirm('Há alterações não salvas nesta ficha. Trocar mesmo assim?'))setEmployee(e.target.value)}}><option value="">Selecione ({visible.length})</option>{visible.map(row=><option key={row.id} value={row.id}>{row.nome} · {roleName(row)}</option>)}</select></Field></div>
  {!context?<Empty title={busy&&employee?'Carregando ficha…':'Selecione um funcionário'} description="A ficha do mês aparece aqui para preencher e conferir."/>:<section aria-label="Marcações do mês" className="premium-time-sheet">
   <div className="premium-person"><div><h2>{selected?.nome||'Marcações do mês'}</h2><p>{roleName(selected)} · CPF {selected?.cpf||'não informado'} {selected?.admissao&&' · Admissão '+String(selected.admissao).slice(0,10).split('-').reverse().join('/')} · Jornada {context.point.jornada_inicio} às {context.point.intervalo_inicio} e {context.point.intervalo_fim} às {context.point.jornada_fim}</p></div>
    <dl><div><dt>Trabalhadas</dt><dd>{hours(worked)}</dd></div><div><dt>Faltas</dt><dd>{absences}</dd></div><div><dt>Dias sem registro</dt><dd>{missing}</dd></div></dl></div>
   <div className="premium-time-actions">{canAct('rh','edit') && <Button variant="secondary" disabled={busy} onClick={()=>void run(autoFill)}>Preencher automaticamente</Button>}{canAct('rh','edit') && <Button variant="secondary" disabled={busy||!missing} onClick={()=>void run(fill)}>Completar pela jornada prevista</Button>}<button type="button" className="link-button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Recolher dias':'Mostrar dias'}</button>{dirty&&<span className="premium-unsaved">Alterações não salvas</span>}</div>
   {expanded&&<><p className="premium-table-note">“Preencher automaticamente” sugere horários para o mês inteiro, com variação de até 7 minutos: confira com as batidas reais. “Completar pela jornada prevista” usa o horário contratado, até hoje.</p>
   <div className="table-wrap time-table"><table className="data-table premium-time-table"><thead><tr><th>Dia</th><th>Tipo</th>{fields.map(([key,label])=><th key={key}>{label}</th>)}<th>Horas</th><th>Observações</th></tr></thead><tbody>{marks.map((row,i)=>{if(beforeAdmission(selected,row.data))return null;const label='Dia '+row.data.slice(-2);return <tr key={row.data} className={row.tipo&&row.tipo!=='trabalho'?'non-workday':''}><td><strong>{row.data.slice(-2)}</strong> {weekday(row.data)}</td><td><select aria-label={label+' ocorrência'} value={row.tipo} disabled={busy} onChange={e=>update(i,'tipo',e.target.value)}><option value="" disabled={!!row.id}>Sem registro</option>{Object.entries(types).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></td>{fields.map(([key,text])=><td key={key}><input aria-label={label+' '+text} type="time" value={row[key]||''} disabled={busy||row.tipo!=='trabalho'} onChange={e=>update(i,key,e.target.value)}/></td>)}<td>{row.tipo==='trabalho'?invalidRow(row)?'Conferir':hours(rowHours(row)):'—'}</td><td><input aria-label={label+' observações'} placeholder={row.tipo==='trabalho'?'Opcional':types[row.tipo]} value={row.observacoes||''} disabled={busy} onChange={e=>update(i,'observacoes',e.target.value)}/></td></tr>})}</tbody></table></div></>}</section>}
 </Card>
 <PremiumMonthlyPanel client={client} people={people} employee={employee} competencia={competencia} blocked={dirty}/>
 <Modal open={team} title={'Completar as fichas de '+people.length+' funcionário(s)?'} onClose={()=>{if(!busy)setTeam(false)}} size="sm"><div className="modal-body"><p>Só os dias sem registro até hoje são gravados, com o horário contratado de cada um e a observação “{SCHEDULE_NOTE}”. Faltas, feriados e horas extras continuam por sua conta.</p>{busy&&<p role="status">{message}</p>}</div><div className="form-actions"><Button variant="secondary" disabled={busy} onClick={()=>setTeam(false)}>Cancelar</Button>{canAct('rh','edit') && <Button disabled={busy||dirty} onClick={()=>void run(fillTeam)}>Completar {people.length} ficha(s)</Button>}</div></Modal>
 </section>;
}
