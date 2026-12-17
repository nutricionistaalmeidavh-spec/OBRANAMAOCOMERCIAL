export type PremiumReadInput={method:'GET';path:string;query?:Record<string,string|number>};
export function premiumTransport(projectId:string,fetchImpl=fetch){
  if(!projectId)throw Error('Selecione a obra vinculada.');
  return {
    async status(signal?:AbortSignal){
      const response=await fetchImpl('/api/v1/web-premium/status',{credentials:'same-origin',headers:{'x-obn-project':projectId},cache:'no-store',signal});
      if(!response.ok)throw Error('Web premium indisponível');
      return response.json();
    },
    async read(input:PremiumReadInput,signal?:AbortSignal){
      if(input.method!=='GET'||!input.path.startsWith('/api/v1/'))throw Error('Piloto somente leitura');
      const response=await fetchImpl('/api/v1/web-premium/transport',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-obn-project':projectId},cache:'no-store',body:JSON.stringify(input),signal});
      if(!response.ok)throw Error('Não foi possível consultar os dados autorizados (HTTP '+response.status+').');
      return response.json();
    }
  };
}
