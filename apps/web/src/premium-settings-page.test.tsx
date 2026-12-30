// @vitest-environment happy-dom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {PremiumSettingsPage} from './premium-settings-page';
vi.mock('../../desktop/src/components/TeamAccessSettings',()=>({default:()=>null}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const settle=async(fn:()=>void)=>{await act(async()=>{fn();await Promise.resolve();await new Promise(resolve=>setTimeout(resolve,0))})};
const button=(text:string)=>[...document.querySelectorAll('button')].find(item=>item.textContent===text);
async function show(first:any,openEditing=vi.fn(async()=>({}))){
 let status=first;const onEditingOpened=vi.fn(),host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 const client:any={status:async()=>status},portal:any={settings:async()=>({company:{name:'MH'}}),health:async()=>({}),backups:async()=>({backups:[]}),openEditing:async()=>{await openEditing();status={...status,writeEnabled:true,canOpenEditing:false}}};
 await settle(()=>root.render(<PremiumSettingsPage client={client} portal={portal} onEditingOpened={onEditingOpened}/>));
 return{host,openEditing,onEditingOpened,close:async()=>{await act(async()=>root.unmount());host.remove()}};
}
it('libera a edição pela web depois de confirmar',async()=>{
 const view=await show({writeEnabled:false,canOpenEditing:true,edition:'construtora'});
 try{
  expect(view.host.textContent).toContain('Somente consulta');
  await settle(()=>button('Liberar edição na web')!.click());expect(view.openEditing).not.toHaveBeenCalled();
  await settle(()=>button('Confirmar')!.click());
  expect(view.openEditing).toHaveBeenCalledTimes(1);expect(view.onEditingOpened).toHaveBeenCalledTimes(1);
  expect(view.host.textContent).toContain('Edição liberada. Você já pode');expect(button('Liberar edição na web')).toBeUndefined();
 }finally{await view.close()}
});
it('sem conferência, explica o que falta e não oferece o botão',async()=>{
 const view=await show({writeEnabled:false,canOpenEditing:false,edition:'construtora'});
 try{expect(view.host.textContent).toContain('Falta conferir os dados');expect(button('Liberar edição na web')).toBeUndefined()}finally{await view.close()}
});
it('mostra o motivo quando o servidor recusa e continua em consulta',async()=>{
 const view=await show({writeEnabled:false,canOpenEditing:true,edition:'construtora'},vi.fn(async()=>{throw Error('A cópia de segurança não foi concluída.')}));
 try{await settle(()=>button('Liberar edição na web')!.click());await settle(()=>button('Confirmar')!.click());expect(view.host.querySelector('[role=alert]')?.textContent).toContain('A cópia de segurança não foi concluída.');expect(view.host.textContent).toContain('Somente consulta');expect(view.onEditingOpened).not.toHaveBeenCalled()}finally{await view.close()}
});

it('outro Admin não vê cópias nem a liberação da edição, e a tela abre sem erro',async()=>{
 const view=await show({writeEnabled:false,canOpenEditing:false,principal:false,edition:'construtora'});
 try{expect(view.host.textContent).toContain('O administrador principal da empresa pode liberar a edição.');expect(button('Criar cópia agora')).toBeUndefined();expect(button('Restaurar dados')).toBeUndefined();expect(view.host.querySelector('[role=alert]')).toBeNull()}finally{await view.close()}
});
