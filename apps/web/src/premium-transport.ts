export type PremiumReadInput={method:'GET';path:string;query?:Record<string,string|number>};
export type PremiumOperationInput={method:'GET'|'POST'|'PUT'|'PATCH'|'DELETE';path:string;query?:Record<string,unknown>;body?:unknown;requestId?:string};
export function premiumTransport(projectId:string,fetchImpl=fetch){
  if(!projectId)throw Error('Selecione a obra vinculada.');
  let workId=0;
  const execute=async(input:PremiumOperationInput,signal?:AbortSignal)=>{
    if(!/^\/api\/v1\/[a-z0-9_/-]+$/.test(input.path)||!['GET','POST','PUT','PATCH','DELETE'].includes(input.method))throw Error('Contrato operacional inválido');
    if(input.method!=='GET'&&!input.requestId)throw Error('Identificador idempotente obrigatório');
    const response=await fetchImpl('/api/v1/web-premium/transport',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-obn-project':projectId,...(workId?{'x-obn-work':String(workId)}:{})},cache:'no-store',body:JSON.stringify(input),signal});
    if(!response.ok){
      if([401,403,409].includes(response.status)&&typeof window!=='undefined')window.dispatchEvent(new Event('premium:check-access'));
      const payload=await response.json().catch(()=>({}));const error=Object.assign(new Error(typeof payload.error==='string'&&/\s/.test(payload.error)?payload.error:'Não foi possível executar a operação autorizada (HTTP '+response.status+').'),{status:response.status,code:payload.code||payload.error,details:payload});
      throw error;
    }
    return response.json();
  };
  return {
    selectWork(id:number){workId=id},
    async status(signal?:AbortSignal){
      const response=await fetchImpl('/api/v1/web-premium/status',{credentials:'same-origin',headers:{'x-obn-project':projectId},cache:'no-store',signal});
      if(!response.ok)throw Error('Web premium indisponível');
      return response.json();
    },
    execute,
    async read(input:PremiumReadInput,signal?:AbortSignal){
      if(input.method!=='GET')throw Error('Piloto somente leitura');
      return execute(input,signal);
    }
  };
}
