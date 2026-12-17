export type ContractRequest={query?:Record<string,unknown>;body?:unknown;requestId?:string}
export class LanContractClient {
  [key:string]:any;
  request(method:string,path:string,options?:ContractRequest):Promise<any>;
  requestBytes(method:string,path:string):Promise<any>;
  list(table:string,filters?:Record<string,unknown>):Promise<any[]>;
  get(table:string,id:number):Promise<any>;
  save(table:string,data:Record<string,unknown>):Promise<any>;
  remove(table:string,id:number,expectedRevision:number):Promise<boolean>;
}
