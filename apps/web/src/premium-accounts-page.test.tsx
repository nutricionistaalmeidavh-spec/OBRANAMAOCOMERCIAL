// @vitest-environment happy-dom
import React,{act} from 'react';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {expect,it} from 'vitest';
import {LanRepositoryCore,SCHEMA} from '../../lan-server/src/repository-core.mjs';
import {applyLanMigrations} from '../../lan-server/src/migrations.mjs';
import {createFinanceServiceClass} from '../../lan-server/src/finance-service-core.mjs';
import domainCore from '../../../packages/domain-core/index.cjs';
import {WorkContextProvider} from '../../desktop/src/hooks/useWorkContext';
import FinancePage from '../../desktop/src/modules/command-center/FinancePage';
import ClassicFinancePage from '../../desktop/src/pages/FinancePage';
const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite'),FinanceService=createFinanceServiceClass(domainCore);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
// A mesma tela da web e do computador, ligada ao serviço real em um banco de teste.
const settle=async(fn:()=>void=()=>{})=>{await act(async()=>{fn();for(let i=0;i<6;i++)await new Promise(done=>setTimeout(done,0))})};
const button=(text:string)=>[...document.querySelectorAll('button')].find(item=>item.textContent===text)!;
const labelled=(text:string)=>document.querySelector(`[aria-label="${text}"]`) as HTMLInputElement;
const type=(input:HTMLInputElement|HTMLTextAreaElement,value:string)=>settle(()=>{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))});
const send=()=>settle(()=>{document.querySelector('[role=dialog] form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))});
const text=()=>document.body.textContent!.replace(/\u00a0/g,' ');
async function show(Page:React.ComponentType){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(SCHEMA);applyLanMigrations(sqlite,resolve(import.meta.dirname,'../../lan-server/migrations'));
 const repo:any=new LanRepositoryCore(sqlite),finance:any=new FinanceService({repository:repo}),company=repo.save('empresas',{razao_social:'Construtora Fictícia'});
 const add=(descricao:string,valor:number,vencimento:string)=>repo.save('contas',{tipo:'pagar',empresa_id:company.id,descricao,competencia:'2026-11',vencimento,valor_centavos:valor,status:'pendente'}).id;
 const ids=[add('Areia',10000,'2026-11-10'),add('Brita',5000,'2026-11-20'),add('Cimento',2000,'2026-11-25')];
 finance.accountPayment(ids[2],{valor_centavos:2000,data:'2026-11-25',forma_pagamento:'PIX'},'inicio');
 let key=0;const rows=(table:string)=>async(filters={})=>repo.list(table,filters,{limit:200,offset:0});
 (window as any).matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 (window as any).fluxoDre={contas:{list:rows('contas'),payment:async(id:number,payment:any)=>finance.accountPayment(id,payment,'k'+ ++key),payments:async(id:number)=>finance.accountPayments(id),reversePayments:async(id:number,input:any)=>finance.reversePayments(id,{...input,requestId:'k'+ ++key},'ana@exemplo.com'),settle:async(input:any)=>finance.settleAccounts({...input,requestId:'k'+ ++key})},
  empresas:{list:rows('empresas')},obras:{list:rows('obras')},categorias:{list:rows('categorias_financeiras')},frentes:{list:rows('frentes_obra')},subfrentes:{list:rows('subfrentes_obra')},storage:{moduleState:async()=>({state:'local'})}};
 localStorage.setItem('artisys.commercial.work-context.v1',JSON.stringify({competencia:'2026-11'}));
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 await settle(()=>root.render(<MemoryRouter><WorkContextProvider><Page/></WorkContextProvider></MemoryRouter>));
 return{ids,paid:()=>sqlite.prepare('SELECT conta_id,valor_centavos,data FROM pagamentos_conta ORDER BY id').all().map((row:any)=>[row.conta_id,row.valor_centavos,row.data]),status:(id:number)=>repo.get('contas',id).status,
  close:async()=>{await act(async()=>root.unmount());host.remove();sqlite.close();localStorage.clear()}};
}
it('baixa em lote: marca as contas em aberto e confirma uma vez, no vencimento de cada uma',async()=>{
 const view=await show(FinancePage);
 try{
  expect(labelled('Selecionar Cimento')).toBeNull();expect(button('Dar baixa')).toBeUndefined();
  await settle(()=>labelled('Selecionar todas as contas em aberto').click());expect(text()).toContain('2 contas selecionadas R$ 150,00');
  await settle(()=>button('Dar baixa').click());expect(text()).toContain('Dar baixa em 2 contas');expect(view.paid()).toHaveLength(1);
  await settle(()=>button('No vencimento de cada uma').click());await send();
  expect(view.paid().slice(1).sort()).toEqual([[view.ids[0],10000,'2026-11-10'],[view.ids[1],5000,'2026-11-20']]);
  expect(document.querySelector('[role=dialog]')).toBeNull();expect(button('Dar baixa')).toBeUndefined();expect(view.status(view.ids[0])).toBe('pago');
 }finally{await view.close()}
});
it('ver baixas: estorna com motivo e mostra o histórico; sem motivo não estorna',async()=>{
 const view=await show(FinancePage);
 try{
  const row=[...document.querySelectorAll('tr')].find(item=>item.textContent!.includes('Cimento'))!;
  await settle(()=>(row.querySelector('[title="Ver baixas"]') as HTMLElement).click());expect(text()).toContain('Valor R$ 20,00 · baixado R$ 20,00');
  await settle(()=>labelled('Estornar baixa de R$\u00a020,00 em 25/11/2026').click());expect(text()).toContain('Estornar R$ 20,00');
  await send();expect(text()).toContain('Escreva o motivo');expect(view.paid()).toHaveLength(1);
  await type(document.querySelector('[role=dialog] textarea')!,'Lançada em dobro');await send();
  expect(view.paid()).toHaveLength(0);expect(view.status(view.ids[2])).toBe('pendente');
  expect(text()).toContain('Esta conta não tem baixas');expect(text()).toContain('Estornadas');expect(text()).toContain('ana@exemplo.com');
 }finally{await view.close()}
});
it('registrar baixa começa no que falta e pede confirmação para juros ou multa, também no visual clássico',async()=>{
 const view=await show(ClassicFinancePage);
 try{
  await type(document.querySelector('input[type=month]')!,'2026-11');
  const open=()=>settle(()=>([...document.querySelectorAll('tr')].find(item=>item.textContent!.includes('Areia'))!.querySelector('[title="Registrar baixa"]') as HTMLElement).click()),value=()=>document.querySelector('[role=dialog] input[inputmode=decimal]') as HTMLInputElement;
  await open();expect(value().value).toBe('100,00');await type(value(),'40,00');await send();
  await open();expect(value().value).toBe('60,00');expect(text()).toContain('Falta R$ 60,00 de R$ 100,00');
  await type(value(),'65,00');await send();expect(text()).toContain('O valor passa R$ 5,00');expect(view.paid()).toHaveLength(2);
  await settle(()=>(document.querySelector('[role=dialog] input[type=checkbox]') as HTMLElement).click());await send();
  expect(view.paid().map(row=>row[1])).toEqual([2000,4000,6500]);expect(view.status(view.ids[0])).toBe('pago');
 }finally{await view.close()}
});
