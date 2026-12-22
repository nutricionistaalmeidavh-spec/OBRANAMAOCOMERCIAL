export type PremiumReadInput={method:'GET';path:string;query?:Record<string,string|number>};
export type PremiumOperationInput={method:'GET'|'POST'|'PUT'|'PATCH'|'DELETE';path:string;query?:Record<string,unknown>;body?:unknown;requestId?:string};
export function premiumTransport(projectId:string,fetchImpl=fetch){
  if(!projectId)throw Error('Selecione a obra vinculada.');
  const execute=async(input:PremiumOperationInput,signal?:AbortSignal)=>{
    if(!/^\/api\/v1\/[a-z0-9_/-]+$/.test(input.path)||!['GET','POST','PUT','PATCH','DELETE'].includes(input.method))throw Error('Contrato operacional inválido');
    if(input.method!=='GET'&&!input.requestId)throw Error('Identificador idempotente obrigatório');
    const response=await fetchImpl('/api/v1/web-premium/transport',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-obn-project':projectId},cache:'no-store',body:JSON.stringify(input),signal});
    if(!response.ok){
      const payload=await response.json().catch(()=>({}));const error=Object.assign(new Error(typeof payload.error==='string'&&/\s/.test(payload.error)?payload.error:'Não foi possível executar a operação autorizada (HTTP '+response.status+').'),{status:response.status,code:payload.code||payload.error,details:payload});
      throw error;
    }
    return response.json();
  };
  return {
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
