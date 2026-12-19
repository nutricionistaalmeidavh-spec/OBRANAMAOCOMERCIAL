import {describe,expect,it,vi} from 'vitest';
import {createRhAdapters} from './premium-rh-adapters';

describe('compatibilidade do assistente admissional compartilhado',()=>{
 it('carrega política e kits ativos reais sem exigir IPC do Electron',async()=>{
  const rows:Record<string,any[]>={
   empresa_documentos_admissionais:[{empresa_id:7,documento_key:'ficha_registro',configuracao_json:'{"modelos_por_cargo":{"2":"99"}}'}],
   cargo_epi_kits:[{empresa_id:7,cargo_id:2,epi_id:4,ativo:1},{empresa_id:7,cargo_id:2,epi_id:5,ativo:0}],
   modelos_documento_rh:[{id:99,chave:'ficha_registro',nome:'Modelo próprio'}]
  };
  const list=vi.fn(async(table:string)=>rows[table]);
  const adapter=createRhAdapters({} as any,{},list,async()=>null);
  const result=await adapter.admissionTemplates();
  expect(result.companyProfiles[0].configuracao.modelos_por_cargo['2']).toBe('99');
  expect(result.epiKits.map(row=>row.epi_id)).toEqual([4]);
  expect(result.templates).toContainEqual(expect.objectContaining({id:'padrao:ficha_registro',selecionado:true}));
  expect(result.templates).toContainEqual(expect.objectContaining({id:99,selecionado:false}));
 });
 it('não mascara indisponibilidade da política',async()=>{
  const adapter=createRhAdapters({} as any,{},async()=>{throw Error('Sem autorização')},async()=>null);
  await expect(adapter.admissionTemplates()).rejects.toThrow('Sem autorização');
 });
});
