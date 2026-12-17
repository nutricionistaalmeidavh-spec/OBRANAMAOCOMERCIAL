import {LanContractClient,type ContractRequest} from '../../desktop/electron/services/lan-contract-client.mjs';
import {premiumTransport,type PremiumOperationInput} from './premium-transport';
/** Exact LAN route/payload implementations inherited from the Desktop contract.
 * This bridge is opt-in and never replaces window.fluxoDre or the local source.
 */
export class PremiumContractClient extends LanContractClient {
  private transport:ReturnType<typeof premiumTransport>;
  constructor(projectId:string,fetchImpl=fetch,private readonly newId=()=>crypto.randomUUID()){super();this.transport=premiumTransport(projectId,fetchImpl)}
  status(signal?:AbortSignal){return this.transport.status(signal)}
  override async request(method:string,path:string,{query,body,requestId}:ContractRequest={}){
    const bodyId=body&&typeof body==='object'&&'requestId' in body&&typeof body.requestId==='string'?body.requestId:undefined;
    const input={method,path,query:Object.fromEntries(Object.entries(query||{}).filter(([,value])=>value!==undefined&&value!==null&&value!=='')),body,...(method==='GET'?{}:{requestId:requestId||bodyId||this.newId()})} as PremiumOperationInput;
    return this.transport.execute(input);
  }
  override async requestBytes(){throw Error('Arquivos operacionais dependem do adaptador R2 homologado.')}
}
