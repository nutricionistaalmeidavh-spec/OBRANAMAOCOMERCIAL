import {describe,it,expect} from 'vitest';
import {parsePremiumRead,executePremiumRead} from '../cloudflare/premium-read-service.mjs';
const scope={role:'admin',principal:true,permissions:{core:['view'],planning:['view'],finance:['view']}};
const repo={list:(table,filters,options)=>[{table,filters,options}],get:()=>({id:1,nome:'Obra'})};
const services={planning:{overview:id=>({id})},finance:{dre:filters=>filters,dashboard:filters=>filters}};
describe('transporte Web premium: contratos LAN e segurança',()=>{
  it('preserva caminhos e parâmetros de leitura e limita paginação',()=>{
    const req=parsePremiumRead({method:'GET',path:'/api/v1/obras',query:{empresa_id:2,limit:30}});
    expect(executePremiumRead(req,scope,repo,services)).toEqual([{table:'obras',filters:{empresa_id:2},options:{limit:30,offset:0}}]);
    expect(executePremiumRead(parsePremiumRead({method:'GET',path:'/api/v1/planning/overview',query:{obra_id:1}}),scope,repo,services)).toEqual({id:1});
  });
  it('nega método de escrita e destinos externos, filtros ignorados ou paginação ilimitada',()=>{
    for(const input of [{method:'POST',path:'/api/v1/obras'},{method:'GET',path:'https://evil.invalid/api/v1/obras'},{method:'GET',path:'/api/v1/obras',query:{unknown:'1'}},{method:'GET',path:'/api/v1/obras',query:{limit:10001}}])
      expect(()=>parsePremiumRead(input)).toThrow();
  });
  it('não amplia permissões nem disponibiliza dados RH ou arquivos nesta fundação',()=>{
    const req=parsePremiumRead({method:'GET',path:'/api/v1/finance/dashboard'});
    expect(()=>executePremiumRead(req,{...scope,principal:false},repo,services)).toThrow();
    expect(()=>executePremiumRead(req,{...scope,permissions:{finance:[]}},repo,services)).toThrow();
    for(const path of ['/api/v1/funcionarios','/api/v1/arquivos','/api/v1/documents/upload'])expect(()=>parsePremiumRead({method:'GET',path})).toThrow();
  });
});
