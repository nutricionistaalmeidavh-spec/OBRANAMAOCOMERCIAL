import {describe,it,expect,vi} from 'vitest';
import {PDFDocument} from 'pdf-lib';
import {reportCell,parseCsv,validateRegistryRows,registryTemplate,buildReportPdf,buildScanPdf,safeDownloadName,readBrowserSpreadsheet} from './premium-browser-files';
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
 it('lê XLSX real sem executar fórmulas e mantém texto com zeros',async()=>{
  const ExcelJS=(await import('exceljs')).default;
  const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('Cadastros');sheet.addRow(['nome','documento']);sheet.addRow(['Empresa QA','0001']);
  const data=await workbook.xlsx.writeBuffer();
  const file=new File([new Uint8Array(data)],'cadastros.xlsx');
  expect(await readBrowserSpreadsheet(file)).toEqual([{name:'Cadastros',rows:[['nome','documento'],['Empresa QA','0001']]}]);
  sheet.getCell('A2').value={formula:'1+1',result:2};const bad=new File([new Uint8Array(await workbook.xlsx.writeBuffer())],'formula.xlsx');
  await expect(readBrowserSpreadsheet(bad)).rejects.toThrow('fórmulas');
 });
});

import {brl} from '../../desktop/src/utils/format';
import {canAct,moneyText} from '../../desktop/src/utils/teamAccess';
it('distingue zero de valor oculto no cartão, planilha e relatório da equipe',()=>{
 const normal=brl(null);
 expect(normal).toContain('0,00');
 const teamAccess={selected:0,writeEnabled:true,works:[
   {id:11,permissions:{finance:['view','edit']}},
   {id:22,permissions:{operation:['view']}}
 ]};
 vi.stubGlobal('window',{fluxoDre:{teamAccess}});
 try{
   expect(brl(0,11)).toBe(normal);
   expect(brl(null,11)).toBe('Sem acesso');
   expect(brl(0,22)).toBe('Sem acesso');
   expect(brl(100)).toBe('Sem acesso');
   expect(moneyText(null,22)).toBe('Sem acesso');
   expect(reportCell(0,'Total (R$)')).toBe('Sem acesso');
   expect(reportCell(0,'Custo da equipe',11)).toBe('Sem acesso');
   expect(reportCell(0,'Quantidade',22)).toBe(0);
   expect(reportCell(0,'Preço',11)).toBe(0);
   expect(canAct('finance','edit',11)).toBe(true);
   expect(canAct('finance','edit',22)).toBe(false);
   teamAccess.writeEnabled=false;
   expect(canAct('finance','edit',11)).toBe(false);
   expect(canAct('finance','view',11)).toBe(true);
 }finally{vi.unstubAllGlobals()}
 expect(brl(null)).toBe(normal);
});
