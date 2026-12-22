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
 it('com os dados na web, mostra o botão do sistema e os atalhos',async()=>{
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const factory=(id:string)=>new PremiumContractClient(id,vi.fn(async()=>new Response(JSON.stringify({authorized:true,pilotEnabled:true,pilotReadAllowed:true,operationalReady:true}))) as typeof fetch);
  try{
   await settle(()=>root.render(<PremiumPilot projectId="qa" clientFactory={factory}/>));
   const links=[...host.querySelectorAll('a')].map(a=>[a.textContent,a.getAttribute('href')]);
   expect(links[0]).toEqual(['Abrir o sistema','./premium.html?project=qa']);
   expect(links).toContainEqual(['Funcionários','./premium.html?project=qa&tela=%2Frh%2Ffuncionarios']);
   expect(host.querySelector('button')).toBeNull();
  }finally{await act(async()=>root.unmount());host.remove()}
 });
});
