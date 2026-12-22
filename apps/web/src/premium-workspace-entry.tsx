import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {PremiumWorkspace} from './premium-workspace';
import {PremiumContractClient} from './premium-contract-client';
const host=document.getElementById('premium-root')!;
const projectId=new URLSearchParams(location.search).get('project')||'';
const back=()=>location.assign('./sistema.html');
if(!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)){
 createRoot(host).render(<section><p role="alert">Selecione uma obra autorizada no portal.</p><button onClick={back}>Voltar ao portal</button></section>);
}else{
 createRoot(host).render(<PremiumWorkspace client={new PremiumContractClient(projectId)} scopeKey={projectId} initialPath={new URLSearchParams(location.search).get('tela')||''} onClose={back}/>);
}
