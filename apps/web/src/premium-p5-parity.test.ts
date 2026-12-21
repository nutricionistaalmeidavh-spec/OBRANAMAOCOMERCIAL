// @vitest-environment node
import {describe,expect,it} from 'vitest';
import JSZip from 'jszip';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {docxTemplates,resolveNativeText} from './premium-docx-templates';
import {buildLocationsPdf,buildPointPdf,buildReceiptPdf,mergePdfs} from './premium-monthly-documents';
import {filterBenefits,readReceiptPolicy} from './premium-office-adapters';
import {generateMonthly,pendingCredits} from './premium-monthly-panel';
import {createPayrollExportCore} from '../../desktop/electron/services/payroll-export-core.mjs';
import {readNoteItems} from '../../desktop/electron/services/note-items-core.mjs';
const context=(extra:any={})=>({employee:{id:1,nome:'Maria da Silva',cpf:'52998224725',empresa_id:1,obra_atual_id:2},company:{id:1,razao_social:'Construtora Exemplo Ltda',cnpj:'12345678000195',politica_recibos:''},cargo:{nome:'Pedreira'},point:{competencia:'2026-12',jornada_inicio:'07:00',jornada_fim:'17:00',intervalo_inicio:'11:00',intervalo_fim:'12:00'},marks:Array.from({length:31},(_,i)=>({data:'2026-12-'+String(i+1).padStart(2,'0'),tipo:i%7===5?'sabado':'trabalho',entrada:'07:00',intervalo_saida:'11:00',intervalo_entrada:'12:00',saida:'17:00'})),benefits:[{id:9,beneficio_id:3,descricao:'Cesta básica',valor_centavos:15000,status:'pendente',quinzena:1,natureza:'credito'}],...extra});
describe('documentos mensais na web',()=>{
 it('gera ficha em uma página e recibos paginados',async()=>{
  expect((await PDFDocument.load(await buildPointPdf(context()))).getPageCount()).toBe(1);
  const many=context({benefits:Array.from({length:7},(_,i)=>({id:i,descricao:'Benefício – '+i,valor_centavos:100}))});
  expect((await PDFDocument.load((await buildReceiptPdf(many))!)).getPageCount()).toBe(3);
  expect(await buildReceiptPdf(context({benefits:[]}))).toBeNull();
 });
 it('nunca cria marcações: sem registro, avisa e gera só o recibo',async()=>{
  await expect(buildPointPdf(context({marks:[]}))).rejects.toThrow('Registre as marcações');
  const sent:any[]=[],client:any={uploadDocument:async(body:any)=>{sent.push(body)}};
  const result=await generateMonthly(client,context({marks:[]}));
  expect(sent.map(item=>item.document.categoria)).toEqual(['recibo_beneficios']);
  expect(result.warnings[0]).toContain('sem marcações');
  expect((await PDFDocument.load(await mergePdfs(result.files))).getPageCount()).toBe(1);
 });
 it('exige cadastro completo e respeita a seleção da empresa',async()=>{
  const bad=context();bad.employee.cpf='';await expect(generateMonthly({} as any,bad)).rejects.toThrow('CPF');
  const policy=JSON.stringify({version:1,benefitIds:[4],point:true,receipts:false});
  expect(readReceiptPolicy(policy)).toMatchObject({point:true,receipts:false});
  expect(filterBenefits(context().benefits,policy)).toEqual([]);
  expect(filterBenefits(context().benefits,'cesta')).toHaveLength(1);
  expect(pendingCredits(context())).toHaveLength(1);
  expect(pendingCredits(context({company:{politica_recibos:policy}}))).toHaveLength(0);
 });
 it('exporta a folha e o mapa de locais',async()=>{
  const module:any=await import('exceljs/dist/exceljs.min.js'),ExcelJS=module.default||module,columns=[{key:'remuneracao.salario',group:'remuneracao',label:'Salário'},{key:'beneficios.transporte',group:'beneficios',label:'Transporte'},{key:'descontos.faltas',group:'descontos',label:'Faltas'},{key:'encargos.inss',group:'encargos',label:'INSS'}];
  const overview={competencia:'2026-12',columns,employees:[{funcionario_nome:'Maria',remuneracao:{salario_centavos:250000},descontos:{faltas_centavos:1000},total_funcionario_centavos:249000,custo_empresa_centavos:300000}],company_expenses:[],totals:{by_column_centavos:{'remuneracao.salario':250000},total_funcionarios_centavos:249000,custo_competencia_centavos:300000}};
  const core=createPayrollExportCore({ExcelJS,PDFDocument,StandardFonts,rgb,columns}),book=new ExcelJS.Workbook();await book.xlsx.load(await core.excel({competencia:'2026-12'},overview));
  expect(book.worksheets[0].getCell('B6').value).toBe(2500);expect(book.worksheets[0].getCell('D6').value).toBe(-10);
  expect((await PDFDocument.load(await core.pdf({competencia:'2026-12'},overview))).getPageCount()).toBe(5);
  const rows=Array.from({length:8},(_,i)=>({id:i+1,nome:'Pav '+i,nivel:i,ordem:i,local_pai_id:null})).concat(Array.from({length:60},(_,i)=>({id:100+i,nome:'Sala '+i,nivel:null,ordem:i,local_pai_id:1})) as any);
  expect((await PDFDocument.load(await buildLocationsPdf({work:{nome:'Obra'},rows,counts:{open:1,byLocal:{'1':{total:1}}},progress:{'0':50}}))).getPageCount()).toBe(2);
 });
 it('lê itens de nota da planilha',()=>{
  expect(readNoteItems([[['Nota 1'],['Descrição','Qtd','Un','Preço unitário'],['Cimento','10,5','sc','32,90']]])).toEqual([{descricao:'Cimento',quantidade:'10.5',unidade:'sc',valor_unitario:'32,9'}]);
  expect(()=>readNoteItems([[['A'],['B']]])).toThrow('Descrição e Quantidade');
 });
});
describe('modelo Word na web',()=>{
 it('preenche os campos e preserva o restante do arquivo',async()=>{
  const zip=new JSZip(),w='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  zip.file('[Content_Types].xml','<Types/>');zip.file('word/styles.xml','<estilo-original/>');
  zip.file('word/document.xml',`<w:document ${w}><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Contrato de </w:t></w:r><w:r><w:t>{{nome_funcionario}}</w:t></w:r><w:r><w:t>{{manual:local}}</w:t></w:r></w:p></w:body></w:document>`);
  const html=await docxTemplates.importDocxBytes(await zip.generateAsync({type:'uint8array'}));
  expect(docxTemplates.hasNativeDocx(html)).toBe(true);expect(docxTemplates.stripNativeDocx(html)).not.toContain('OBRA_DOCX_SOURCE');
  const out=await JSZip.loadAsync((await docxTemplates.fillNativeDocx(html,value=>resolveNativeText(value,{nome:'Ana & Filhos'},{razao_social:'X'})))!);
  const xml=await out.file('word/document.xml')!.async('string');
  expect(xml).toContain('Ana &amp; Filhos');expect(xml).toContain('<w:b/>');expect(xml).toContain('________________');expect(await out.file('word/styles.xml')!.async('string')).toBe('<estilo-original/>');
 });
 it('recusa Word com macro ou vínculo externo',async()=>{
  const zip=new JSZip();zip.file('word/document.xml','<x/>');zip.file('word/vbaProject.bin','x');
  await expect(docxTemplates.importDocxBytes(await zip.generateAsync({type:'uint8array'}))).rejects.toThrow('componentes ativos');
 });
});
