import {describe,it,expect} from 'vitest';
import {PDFDocument} from 'pdf-lib';
import {parseCsv,validateRegistryRows,registryTemplate,buildReportPdf,buildScanPdf,safeDownloadName} from './premium-browser-files';
describe('adaptadores portáveis de arquivos',()=>{
 it('lê CSV com aspas, delimitador dentro do campo e quebra de linha',()=>{
  expect(parseCsv('\ufeffnome;documento\r\n"Empresa; A";"001"\r\n"Nome\nComposto";002')).toEqual([['nome','documento'],['Empresa; A','001'],['Nome\nComposto','002']]);
  expect(()=>parseCsv('nome;documento\n"aberto')).toThrow();
 });
 it('valida cabeçalhos e exige dados obrigatórios sem converter documentos em números',()=>{
  expect(validateRegistryRows('clientes',[['nome','documento'],['Cliente','001']],12)).toEqual([{empresa_id:12,nome:'Cliente',documento:'001'}]);
  expect(()=>validateRegistryRows('clientes',[['nome','id'],['Cliente','3']],12)).toThrow();
  expect(()=>validateRegistryRows('clientes',[['nome'],['']],12)).toThrow();
  expect(registryTemplate('clientes')).toContain('nome;documento');
 });
 it('gera PDF real, multipágina, sem HTML ou serviço externo',async()=>{
  const pdf=await buildReportPdf('Relatório QA',['Nome','Documento'],Array.from({length:90},(_,i)=>['Cliente '+i,'001']));
  const loaded=await PDFDocument.load(pdf);
  expect(loaded.getPageCount()).toBeGreaterThan(1);
 });
 it('gera um PDF de páginas de imagem em ordem e rejeita formato indevido',async()=>{
  const data=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7xoAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
  const pdf=await buildScanPdf([{bytes:data,mime:'image/png'},{bytes:data,mime:'image/png'}]);
  expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
  await expect(buildScanPdf([{bytes:data,mime:'image/svg+xml'}])).rejects.toThrow();
 });
 it('não permite nomes de download com caminhos',()=>expect(safeDownloadName('../a/b.pdf')).toBe('.._a_b.pdf'));
});
