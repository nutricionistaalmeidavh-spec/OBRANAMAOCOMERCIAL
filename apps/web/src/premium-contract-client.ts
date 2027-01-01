import {LanContractClient,type ContractRequest} from '../../desktop/electron/services/lan-contract-client.mjs';
import {premiumTransport,type PremiumOperationInput} from './premium-transport';
/** Exact LAN route/payload implementations inherited from the Desktop contract.
 * This bridge is opt-in and never replaces window.fluxoDre or the local source.
 */
export class PremiumContractClient extends LanContractClient {
  private transport:ReturnType<typeof premiumTransport>;
  constructor(projectId:string,fetchImpl=fetch,private readonly newId=()=>crypto.randomUUID()){super();this.transport=premiumTransport(projectId,fetchImpl)}
  scoped=false;
  private team:any;
  selectWork(id:number,status:any){this.team=status;this.scoped=true;this.transport.selectWork(id)}
  status(signal?:AbortSignal){return this.transport.status(signal)}
  override async request(method:string,path:string,{query,body,requestId}:ContractRequest={}){
    if(this.team&&method==='GET'){
      // Optional catalogs loaded alongside a screen are unavailable outside their domain.
      const table=path.slice(8);
      const domain=({funcionarios:'rh',funcionario_obras:'rh',documentos:'documents',arquivos:'documents',contas:'finance',fornecedores:'finance',categorias_financeiras:'finance',contratos_obra:'finance',materiais_estoque:'finance',pedidos_compra:'finance',itens_orcamentarios:'planning',medicoes:'planning',cronograma_etapas:'planning',etapas_obra:'planning',frentes_obra:'operation',locais_obra:'operation',rdos:'operation'} as Record<string,string>)[table];
      const works=this.team.works.filter((w:any)=>!this.team.selected||w.id===this.team.selected);
      if(['cargos','beneficios','epis','cargo_beneficios','modelos_documento_rh','empresa_documentos_admissionais'].includes(table)||domain&&!works.some((w:any)=>w.permissions[domain]?.includes('view')))return [];
    }
    const bodyId=body&&typeof body==='object'&&'requestId' in body&&typeof body.requestId==='string'?body.requestId:undefined;
    const input={method,path,query:Object.fromEntries(Object.entries(query||{}).filter(([,value])=>value!==undefined&&value!==null&&value!=='')),body,...(method==='GET'?{}:{requestId:requestId||bodyId||this.newId()})} as PremiumOperationInput;
    return this.transport.execute(input);
  }
  override async requestBytes(method:string,path:string){
    if(method!=='GET'||!/^\/api\/v1\/files\/\d+\/content$/.test(path))throw Error('Rota de arquivo inválida');
    const data=await this.transport.execute({method:'GET',path});
    if(typeof data?.contentBase64!=='string')throw Error('Conteúdo do arquivo indisponível');
    return Uint8Array.from(atob(data.contentBase64),char=>char.charCodeAt(0));
  }
}
