// @vitest-environment happy-dom
import * as React from 'react';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,it,expect,vi} from 'vitest';
import {PremiumPilot} from './premium-pilot';
import {PremiumContractClient} from './premium-contract-client';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const settle=async(fn:()=>void)=>{await act(async()=>{fn();await Promise.resolve();await new Promise(resolve=>setTimeout(resolve,0))})};
describe('interface premium compartilha cadastros com o Desktop',()=>{
 it.each([['desktop','Levar os dados para a web'],['web','Começar pela web']])('licença liberada sem dados na web orienta o início: %s',async(startFrom,text)=>{
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const factory=(id:string)=>new PremiumContractClient(id,vi.fn(async()=>new Response(JSON.stringify({authorized:true,pilotEnabled:true,pilotReadAllowed:true,operationalReady:false,startFrom}))) as typeof fetch);
  try{await settle(()=>root.render(<PremiumPilot projectId="qa" clientFactory={factory}/>));expect(host.textContent).toContain(text);expect(host.textContent).not.toContain('Consultar cadastros');expect(host.querySelector('a')).toBeNull()}finally{await act(async()=>root.unmount());host.remove()}
 });
 it('oculta o piloto para uma licença não autorizada',async()=>{
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const factory=(id:string)=>new PremiumContractClient(id,vi.fn(async()=>new Response(JSON.stringify({authorized:false,pilotEnabled:true,pilotReadAllowed:true,operationalReady:true}))) as typeof fetch);
  try{await settle(()=>root.render(<PremiumPilot projectId="qa" clientFactory={factory}/>));expect(host.textContent).toBe('')}finally{await act(async()=>root.unmount());host.remove()}
 });
 it('envia atualização e exclusão versionadas no ambiente de escrita simulado',async()=>{
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  let rows=[{id:1,revision:2,razao_social:'Empresa QA'}];
  const requests:any[]=[];
  const fake=vi.fn(async(url:unknown,init?:RequestInit)=>{
   if(String(url).endsWith('/status'))return new Response(JSON.stringify({authorized:true,pilotEnabled:true,pilotReadAllowed:true,operationalReady:true}));
   const op=JSON.parse(String(init?.body||'{}'));requests.push(op);
   if(op.method==='PUT'){rows=[{...rows[0],revision:3}];return new Response(JSON.stringify(rows[0]))}
   if(op.method==='DELETE'){rows=[];return new Response(JSON.stringify({ok:true}))}
   return new Response(JSON.stringify(rows));
  });
  const factory=(id:string)=>new PremiumContractClient(id,fake as typeof fetch);
  const click=async(label:string)=>settle(()=>{const b=Array.from(host.querySelectorAll('button')).find(x=>x.textContent===label);expect(b).toBeTruthy();b!.click()});
  try{
   await settle(()=>root.render(<PremiumPilot projectId="qa" clientFactory={factory}/>));
   await click('Consultar cadastros');await click('Editar');
   const form=host.querySelector('form');expect(form).toBeTruthy();
   await settle(()=>form!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
   expect(requests.find(x=>x.method==='PUT')).toBeTruthy();
   await click('Excluir');await click('Confirmar exclusão');
   expect(requests.find(x=>x.method==='DELETE')).toBeTruthy();
   expect(host.textContent).not.toContain('Empresa QA');
  }finally{await act(async()=>root.unmount());host.remove()}
 });
});
