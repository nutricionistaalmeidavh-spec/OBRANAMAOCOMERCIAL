import * as React from 'react';
import {Button,Field} from '../../desktop/src/components/ui';
import {Feedback} from './premium-ui';
import ReceiptPolicySelection from '../../desktop/src/components/ReceiptPolicySelection';
import type {PremiumContractClient} from './premium-contract-client';
import {bytesToBase64,downloadBytes,safeDownloadName} from './premium-browser-files';
import {assertMonthlyIdentity,brl,buildPointPdf,buildReceiptPdf,mergePdfs,type MonthlyContext} from './premium-monthly-documents';
import {filterBenefits,readReceiptPolicy} from './premium-office-adapters';
type Row=Record<string,any>;
type Pending={id:number;nome:string;credits:Row[]};
const methods=['PIX','Transferência','Dinheiro','Boleto','Cartão'];
const today=()=>{const now=new Date();return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)};
export async function monthlyContext(client:PremiumContractClient,employeeId:number,competencia:string):Promise<MonthlyContext>{
 const data:any=await client.timeDocumentContext({funcionario_id:employeeId,competencia});
 return {...data,marks:data.marks||[],benefits:filterBenefits((data.benefits||[]).filter((row:Row)=>!row.natureza||row.natureza==='credito'),data.company?.politica_recibos)};
}
export const pendingCredits=(context:MonthlyContext)=>readReceiptPolicy(context.company.politica_recibos).receipts?context.benefits.filter(row=>row.status==='pendente'&&row.valor_centavos>0&&[1,2].includes(row.quinzena)):[];
/** Gera e arquiva os documentos de um funcionário conforme a seleção salva da empresa. */
export async function generateMonthly(client:PremiumContractClient,context:MonthlyContext){
 assertMonthlyIdentity(context);
 const {employee,point}=context,policy=readReceiptPolicy(context.company.politica_recibos),files:Uint8Array[]=[],warnings:string[]=[];
 const store=async(bytes:Uint8Array,title:string,categoria:string)=>{
  files.push(bytes);
  await client.uploadDocument({file:{name:safeDownloadName(title+' - '+employee.nome+'.pdf'),mimeType:'application/pdf',contentBase64:bytesToBase64(bytes)},document:{empresa_id:employee.empresa_id,obra_id:employee.obra_atual_id||null,funcionario_id:employee.id,categoria,titulo:title,status_assinatura:'nao_assinado'}});
 };
 if(policy.point){if(context.marks.length)await store(await buildPointPdf(context),'Ficha de ponto - '+point.competencia,'ponto');else warnings.push('ficha de ponto sem marcações registradas')}
 if(policy.receipts){const receipt=await buildReceiptPdf(context);if(receipt)await store(receipt,'Recibos de benefícios - '+point.competencia,'recibo_beneficios');else warnings.push('sem lançamentos de crédito para os benefícios selecionados. Se a folha do mês ainda não foi gerada, use Gerar folha na tela Folha')}
 return {files,warnings};
}
export function PremiumMonthlyPanel({client,people,employee,competencia,blocked=false}:{client:PremiumContractClient;people:Row[];employee:string;competencia:string;blocked?:boolean}){
 const [busy,setBusy]=React.useState(''),[error,setError]=React.useState(''),[message,setMessage]=React.useState(''),[warnings,setWarnings]=React.useState<string[]>([]),[policyReady,setPolicyReady]=React.useState(false),[review,setReview]=React.useState<{ids:number[];pending:Pending[]}|null>(null),[pdf,setPdf]=React.useState(''),[date,setDate]=React.useState(today),[method,setMethod]=React.useState('');
 const policyState=React.useCallback((ready:boolean,saving:boolean)=>setPolicyReady(ready&&!saving),[]);
 React.useEffect(()=>{setReview(null);setMessage('');setWarnings([]);setPdf('')},[employee,competencia]);
 React.useEffect(()=>()=>{if(pdf)URL.revokeObjectURL(pdf)},[pdf]);
 const name=(id:number)=>people.find(row=>row.id===id)?.nome||'Funcionário';
 const guard=async(label:string,task:()=>Promise<void>)=>{setBusy(label);setError('');setMessage('');setWarnings([]);try{await task()}catch(e){setError((e as Error).message)}finally{setBusy('')}};
 const generate=async(ids:number[],notes:string[]=[])=>{
  const files:Uint8Array[]=[],found=[...notes];let done=0;
  for(const [index,id] of ids.entries()){
   setBusy('Gerando '+(index+1)+' de '+ids.length+'…');
   // Um cadastro incompleto não impede os demais funcionários.
   try{const result=await generateMonthly(client,await monthlyContext(client,id,competencia));files.push(...result.files);if(result.files.length)done++;found.push(...result.warnings.map(text=>name(id)+': '+text))}
   catch(e){if(ids.length===1)throw e;found.push(name(id)+': '+(e as Error).message)}
  }
  setWarnings(found);
  if(!files.length){setMessage('Nenhum documento gerado.');return}
  const merged=await mergePdfs(files);setPdf(URL.createObjectURL(new Blob([new Uint8Array(merged)],{type:'application/pdf'})));
  downloadBytes(merged,(ids.length===1?'documentos-'+safeDownloadName(name(ids[0])):'lote-rh')+'-'+competencia+'.pdf','application/pdf');
  setMessage(files.length+' documento(s) de '+done+' funcionário(s) arquivado(s) em Documentos e baixado(s) em um único PDF para impressão.');
 };
 const start=(ids:number[])=>guard('Conferindo créditos…',async()=>{
  const pending:Pending[]=[],notes:string[]=[];
  for(const id of ids)try{const credits=pendingCredits(await monthlyContext(client,id,competencia));if(credits.length)pending.push({id,nome:name(id),credits})}catch(e){if(ids.length===1)throw e;notes.push(name(id)+': créditos não conferidos')}
  if(pending.length){setMethod('');setDate(today());setReview({ids,pending});return}
  await generate(ids,notes);
 });
 const finish=(pay:boolean)=>guard('Registrando…',async()=>{
  const current=review!;const notes:string[]=[];
  if(pay)for(const item of current.pending){
   try{await client.payrollConfirmReceiptCredits({funcionario_id:item.id,competencia,data:date,forma_pagamento:method,receiptCredits:item.credits.map(({id,valor_centavos})=>({id,valor_centavos}))})}
   catch(e){notes.push(item.nome+': baixa não registrada. '+(e as Error).message)}
  }
  setReview(null);await generate(current.ids,notes);
 });
 return <section className="card" aria-label="Documentos do mês"><div className="card-header"><div><h2>Documentos do mês</h2><span>Fichas de ponto e recibos de benefícios, arquivados em Documentos e baixados em um PDF</span></div></div>
 <div className="card-body premium-stack">
 <ReceiptPolicySelection disabled={!!busy||!!review} onState={policyState}/>
 <div className="premium-time-actions"><Button disabled={!!busy||!!review||!policyReady||!people.length||blocked} onClick={()=>void start(people.map(row=>row.id))}>Gerar de todos os ativos ({people.length})</Button><Button variant="secondary" disabled={!!busy||!!review||!policyReady||!employee||blocked} onClick={()=>void start([Number(employee)])}>Gerar deste funcionário</Button></div>
 {blocked&&<p>Salve a ficha antes de gerar os documentos.</p>}
 {busy&&<p role="status">{busy}</p>}<Feedback error={error} message={message}/>
 {pdf&&<p><a className="button button-secondary" href={pdf} target="_blank" rel="noreferrer">Abrir PDF para imprimir</a></p>}
 {warnings.length>0&&<details open><summary>{warnings.length} avisos</summary><ul>{warnings.map((text,i)=><li key={i}>{text}</li>)}</ul></details>}
 {review&&<form className="premium-review" onSubmit={e=>{e.preventDefault();void finish(true)}}><h3>Créditos de benefícios pendentes: {brl(review.pending.flatMap(item=>item.credits).reduce((sum,row)=>sum+row.valor_centavos,0))}</h3><p>Dê baixa somente se já foram pagos. Também é possível gerar os PDFs e deixar os créditos pendentes.</p>
  {review.pending.map(item=><div key={item.id}><strong>{item.nome}</strong><ul>{item.credits.map(row=><li key={row.id}>{row.descricao}: {brl(row.valor_centavos)}</li>)}</ul></div>)}
  <div className="supply-filters"><Field label="Data do pagamento"><input type="date" required max={today()} value={date} disabled={!!busy} onChange={e=>setDate(e.target.value)}/></Field><Field label="Forma de pagamento"><select required value={method} disabled={!!busy} onChange={e=>setMethod(e.target.value)}><option value="">Selecione</option>{methods.map(item=><option key={item}>{item}</option>)}</select></Field></div>
  <div className="premium-time-actions"><Button type="submit" disabled={!!busy||!method||!date||date>today()}>Dar baixa e gerar</Button><Button type="button" variant="secondary" disabled={!!busy} onClick={()=>void finish(false)}>Gerar sem dar baixa</Button><Button type="button" variant="ghost" disabled={!!busy} onClick={()=>setReview(null)}>Cancelar</Button></div></form>}
 </div></section>;
}
