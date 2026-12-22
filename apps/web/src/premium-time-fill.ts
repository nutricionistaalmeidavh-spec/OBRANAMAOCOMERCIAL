type Row=Record<string,any>;
export const SCHEDULE_NOTE='Jornada prevista';
export const timeFields=['entrada','intervalo_saida','intervalo_entrada','saida'] as const;
const minutes=(value:unknown)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value||''))?Number(String(value).slice(0,2))*60+Number(String(value).slice(3)):null;
/** Todos os dias do mês, com o que já está gravado. */
export function monthRows(competencia:string,saved:Row[]):Row[]{
 const [year,month]=competencia.split('-').map(Number),days=new Date(year,month,0).getDate(),byDate=new Map(saved.map(row=>[row.data,row]));
 return Array.from({length:days},(_,i)=>{const data=competencia+'-'+String(i+1).padStart(2,'0');return byDate.get(data)||{data,tipo:'',entrada:'',intervalo_saida:'',intervalo_entrada:'',saida:'',observacoes:''}});
}
/**
 * Completa os dias sem registro, até hoje, com o horário contratado exato e a
 * indicação de que é a jornada prevista. Não simula batidas nem altera o que já existe.
 */
export function fillFromSchedule(rows:Row[],point:Row,today:string,admissao?:string|null){
 const schedule={entrada:point.jornada_inicio,intervalo_saida:point.intervalo_inicio,intervalo_entrada:point.intervalo_fim,saida:point.jornada_fim};
 if(invalidRow({...schedule,tipo:'trabalho'}))throw Error('Complete a jornada prevista no cadastro do funcionário.');
 let filled=0;
 const next=rows.map(row=>{
  if(row.tipo||row.id||row.observacoes||timeFields.some(key=>row[key])||row.data>today||(admissao&&row.data<String(admissao).slice(0,10)))return row;
  filled++;const weekday=new Date(row.data+'T12:00:00').getDay();
  return weekday===0||weekday===6?{...row,tipo:weekday?'sabado':'domingo'}:{...row,tipo:'trabalho',...schedule,observacoes:SCHEDULE_NOTE};
 });
 return {rows:next,filled};
}
export function rowHours(row:Row){
 if(row.tipo!=='trabalho')return 0;
 const [a,b,c,d]=timeFields.map(key=>minutes(row[key]));
 return a===null||b===null||c===null||d===null||b<a||c<b||d<c?0:(b-a+d-c)/60;
}
export const invalidRow=(row:Row)=>row.tipo==='trabalho'&&rowHours(row)===0;

export const AUTO_NOTE='Horários sugeridos automaticamente — conferir';
// Mesmo cálculo do TimeService do desktop, usando Web Crypto no navegador.
export async function suggestMonth(rows:Row[],point:Row,employeeId:number,admission?:string){
 const result=fillFromSchedule(rows,point,rows[rows.length-1]?.data||'',admission);
 await Promise.all(result.rows.map(async(row,i)=>{
  if(row===rows[i]||row.tipo!=='trabalho')return;
  row.observacoes=AUTO_NOTE;
  await Promise.all(timeFields.map(async(key,slot)=>{
   const input=new TextEncoder().encode(employeeId+'|'+row.data+'|'+slot);
   const byte=new Uint8Array(await crypto.subtle.digest('SHA-256',input))[slot];
   const index=byte%14;
   const delta=index<7?index-7:index-6;
   const total=Math.max(0,Math.min(1439,minutes(row[key])!+(slot===2?Math.abs(delta):delta)));
   row[key]=String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
  }));
 }));
 return result;
}
