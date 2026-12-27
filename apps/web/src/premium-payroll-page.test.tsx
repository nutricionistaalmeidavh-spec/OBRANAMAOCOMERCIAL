// @vitest-environment happy-dom
import React,{act} from 'react';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {expect,it,vi} from 'vitest';
import {LanRepositoryCore,SCHEMA} from '../../lan-server/src/repository-core.mjs';
import {applyLanMigrations} from '../../lan-server/src/migrations.mjs';
import {createPayrollServiceClass} from '../../lan-server/src/payroll-service-core.mjs';
import domainCore from '../../../packages/domain-core/index.cjs';
import {WorkContextProvider} from '../../desktop/src/hooks/useWorkContext';
import PayrollPage from '../../desktop/src/pages/PayrollPage';
import DashboardPage from '../../desktop/src/modules/command-center/DashboardPage';
vi.mock('../../desktop/src/components/RhMigrationNotice',()=>({RhMigrationNotice:()=>null}));
vi.mock('../../desktop/src/components/PayrollImportModal',()=>({default:()=>null}));
const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite'),PayrollService=createPayrollServiceClass(domainCore);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
// A mesma tela da web e do computador, ligada ao serviço real da folha em um banco de teste.
const settle=async(fn:()=>void=()=>{})=>{await act(async()=>{fn();for(let i=0;i<6;i++)await new Promise(resolve=>setTimeout(resolve,0))})};
const button=(text:string)=>[...document.querySelectorAll('button')].find(item=>item.textContent===text);
async function show(Page:React.ComponentType,competencia:string,prepare:(repo:any,payroll:any,company:any,person:any)=>void=()=>{}){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(SCHEMA);applyLanMigrations(sqlite,resolve(import.meta.dirname,'../../lan-server/migrations'));const repo:any=new LanRepositoryCore(sqlite);
 const payroll:any=new PayrollService({repository:repo}),company=repo.save('empresas',{razao_social:'Construtora Fictícia'});
 const person=repo.save('funcionarios',{empresa_id:company.id,nome:'Ana Fictícia',status:'ativo',salario_centavos:250000});
 prepare(repo,payroll,company,person);
 const calls:string[]=[],bind=(name:string,fn=name)=>async(data:any)=>{calls.push(name);return payroll[fn](data)},rows=(table:string)=>async()=>repo.list(table,{},{limit:200,offset:0});
 (window as any).matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 (window as any).fluxoDre={folha:{overview:bind('overview'),pending:bind('pending'),employee:bind('employee','getEmployee'),generate:bind('generate')},funcionarios:{list:rows('funcionarios')},cargos:{list:rows('cargos')},empresas:{list:rows('empresas')},obras:{list:rows('obras')},relatorios:{dashboard:async()=>({obras_atencao:[],trend:[],receitas:0,despesas:0,resultado:0})}};
 localStorage.setItem('artisys.commercial.work-context.v1',JSON.stringify({competencia}));
 const db=repo.connection(),changes=()=>db.prepare('SELECT total_changes() n').get().n,before=changes();
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 await settle(()=>root.render(<MemoryRouter><WorkContextProvider><Page/></WorkContextProvider></MemoryRouter>));
 return{host,calls,wrote:()=>changes()-before,accounts:()=>db.prepare('SELECT descricao,valor_centavos,status FROM contas WHERE deleted_at IS NULL').all(),
  month:async(value:string)=>settle(()=>{const input=host.querySelector('input[type=month]') as HTMLInputElement;Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}),
  close:async()=>{await act(async()=>root.unmount());host.remove();sqlite.close();localStorage.clear()}};
}
it('abrir a Folha e navegar pelos meses não grava nada; o botão gera a folha',async()=>{
 const view=await show(PayrollPage,'2026-08');
 try{
  for(const month of ['2026-09','2026-10','2027-06']){await view.month(month);expect(view.host.textContent).toContain('Esta folha ainda não está em contas a pagar')}
  expect(view.host.textContent).toContain('Ana Fictícia');expect(view.calls).toContain('employee');
  expect(view.wrote()).toBe(0);expect(view.accounts()).toEqual([]);
  await view.month('2026-10');await settle(()=>button('Gerar folha')!.click());
  expect(view.accounts()).toEqual([{descricao:'Folha 2026-10',valor_centavos:250000,status:'pendente'}]);
  expect(view.host.textContent).not.toContain('Esta folha ainda não está em contas a pagar');expect(button('Gerar folha')).toBeUndefined();
  const written=view.wrote();await view.month('2026-09');await view.month('2026-10');expect(view.wrote()).toBe(written);
 }finally{await view.close()}
});
it('folha com conta paga fica como está e só recalcula depois de confirmar',async()=>{
 const view=await show(PayrollPage,'2026-10',(repo,payroll,_company,person)=>{
  payroll.generate({competencia:'2026-10'});const id=repo.connection().prepare('SELECT id FROM contas').get().id;
  repo.save('pagamentos_conta',{conta_id:id,valor_centavos:250000,data:'2026-11-05'});repo.connection().prepare("UPDATE contas SET status='pago' WHERE id=?").run(id);
  repo.save('funcionarios',{id:person.id,salario_centavos:200000});
 });
 try{
  expect(view.host.textContent).toContain('A conta desta folha já tem pagamento');expect(view.wrote()).toBe(0);
  await settle(()=>button('Recalcular folha')!.click());expect(view.calls).not.toContain('generate');
  await settle(()=>button('Recalcular')!.click());expect(view.accounts()).toEqual([{descricao:'Folha 2026-10',valor_centavos:200000,status:'pago'}]);
 }finally{await view.close()}
});
it('avisa que o mês já tem conta de folha lançada por fora',async()=>{
 const view=await show(PayrollPage,'2026-10',(repo,_payroll,company)=>{
  const category=repo.connection().prepare("SELECT id FROM categorias_financeiras WHERE lower(nome)='folha de pagamento'").get()||repo.save('categorias_financeiras',{nome:'Folha de pagamento',natureza:'despesa',grupo_dre:'pessoal',ativa:1});
  repo.save('contas',{empresa_id:company.id,tipo:'pagar',categoria_id:category.id,descricao:'Folha líquida fictícia',competencia:'2026-10',vencimento:'2026-11-05',valor_bruto_centavos:240000,valor_centavos:240000,status:'pago'});
 });
 try{expect(view.host.textContent).toContain('Já existe uma conta de folha neste mês: Folha líquida fictícia');expect(view.wrote()).toBe(0)}finally{await view.close()}
});
it('abrir o Painel lembra da folha a pagar sem criar conta',async()=>{
 const view=await show(DashboardPage,'2026-10');
 try{expect(view.host.textContent).toContain('1ª quinzena da folha de');expect(view.wrote()).toBe(0);expect(view.accounts()).toEqual([])}finally{await view.close()}
});
