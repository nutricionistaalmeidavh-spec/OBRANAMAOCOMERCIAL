import {ConcurrencyService} from '../../lan-server/src/concurrency-service.mjs';
import {parseDecimal} from '../../desktop/electron/services/note-items-core.mjs';
/** Edição em planilha com as mesmas regras do Desktop: tudo ou nada, até 500 linhas. */
const TABLE={orcamento:'itens_orcamentarios',financeiro:'contas',cronograma:'cronograma_etapas',etapas:'frentes_obra',subetapas:'subfrentes_obra'};
export const sheetTables=Object.freeze({...TABLE});
const STATUSES={cronograma:['pendente','em_andamento','concluida','atrasada'],etapas:['ativa','pausada','concluida'],subetapas:['ativa','pausada','concluida']};
const fail=message=>{throw Object.assign(new Error(message),{sheet:true})};
const has=(row,key)=>row[key]!==undefined;
const id=(value,label)=>{const n=Number(value);if(!Number.isSafeInteger(n)||n<=0)fail(label);return n};
const optionalId=value=>value===null||value===undefined||value===''?null:id(value,'Vínculo inválido.');
const cents=(value,label)=>{if(value===null||value===''||!Number.isSafeInteger(Number(value))||Number(value)<0)fail(label+' inválido.');return Number(value)};
const name=(value,label)=>{const text=String(value??'').trim();if(!text||text.length>255)fail(label+' é obrigatório e aceita até 255 caracteres.');return text};
const order=value=>{const n=Number(value??0);if(!Number.isSafeInteger(n)||n<0)fail('Ordem inválida.');return n};
const percent=(value,label)=>{const n=parseDecimal(value);if(n===null||n<0||n>100)fail(label+' deve estar entre 0 e 100.');return n};
const date=value=>{if(value===null||value===undefined||value==='')return null;const parsed=new Date(value+'T00:00:00.000Z');if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==value)fail('Data inválida (AAAA-MM-DD).');return value};
const status=(area,value)=>{if(!STATUSES[area].includes(String(value)))fail('Status inválido.');return String(value)};
const text=(value,max)=>String(value??'').slice(0,max);
function budget(row){
  const quantidade=parseDecimal(row.quantidade);if(quantidade===null||quantidade<0)fail('Quantidade inválida.');
  const out={quantidade,valor_unitario_centavos:cents(row.valor_unitario_centavos,'Preço unitário')};
  if(has(row,'descricao'))out.descricao=name(row.descricao,'Descrição');
  if(has(row,'unidade'))out.unidade=name(row.unidade,'Unidade');
  if(has(row,'codigo'))out.codigo=row.codigo===null?null:text(row.codigo,120);
  if(has(row,'tipo')){if(!['material','mao_de_obra','equipamento','servico'].includes(row.tipo))fail('Tipo inválido.');out.tipo=row.tipo}
  for(const key of ['frente_id','subfrente_id','etapa_id'])if(has(row,key))out[key]=optionalId(row[key]);
  return out;
}
function finance(row){
  const value=cents(row.valor_centavos,'Valor');if(!value)fail('Valor precisa ser maior que zero.');
  const out={valor_centavos:value,valor_bruto_centavos:value};
  if(has(row,'descricao'))out.descricao=name(row.descricao,'Descrição');
  if(has(row,'vencimento'))out.vencimento=date(row.vencimento)||fail('Vencimento é obrigatório.');
  if(has(row,'competencia')){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(row.competencia)))fail('Competência inválida.');out.competencia=row.competencia}
  return out;
}
function structure(area,row,old){
  const pick=key=>row[key]??old?.[key];
  if(area==='cronograma'){
    const start=date(pick('previsto_inicio')),end=date(pick('previsto_fim'));
    if(start&&end&&start>end)fail('Data de início deve ser anterior ou igual ao fim.');
    return {nome:name(pick('nome'),'Nome'),frente_id:id(pick('frente_id'),'Vincule a programação a uma etapa válida.'),responsavel:text(pick('responsavel'),200),previsto_inicio:start,previsto_fim:end,percentual_previsto:percent(pick('percentual_previsto')??0,'% previsto'),percentual_realizado:percent(pick('percentual_realizado')??0,'% realizado'),custo_planejado_centavos:cents(pick('custo_planejado_centavos')??0,'Custo planejado'),custo_realizado_centavos:cents(pick('custo_realizado_centavos')??0,'Custo realizado'),status:status(area,pick('status')??'pendente')};
  }
  const base={nome:name(pick('nome'),'Nome'),codigo:text(pick('codigo'),80),ordem:order(pick('ordem')),status:status(area,pick('status')??'ativa'),observacoes:text(pick('observacoes'),1000)};
  if(area==='etapas')return base;
  const front=id(pick('frente_id'),'Subetapa exige uma etapa de origem.');
  if(old&&Number(old.frente_id)!==front)fail('Não altere a etapa de origem de uma subetapa já vinculada. Abra o cadastro para revisar.');
  return {...base,frente_id:front,pavimento:text(pick('pavimento'),120),escopo:text(pick('escopo'),1000)};
}
export function commitSheet(repo,db,{area,obraId,empresaId,rows}={}){
  if(!Object.hasOwn(TABLE,String(area)))fail('Área não permite edição em planilha.');
  if(!Array.isArray(rows)||!rows.length||rows.length>500)fail('Informe de 1 a 500 linhas.');
  const table=TABLE[area],work=area==='financeiro'?null:id(obraId,'Selecione uma obra válida.'),company=empresaId?id(empresaId,'Empresa inválida.'):null;
  const concurrency=new ConcurrencyService({db}),seen=new Set(),ids=[];
  rows.forEach((row,index)=>{
    try{
      if(!row||typeof row!=='object')fail('Linha inválida.');
      const existing=row.id===null||row.id===undefined||row.id===''?null:id(row.id,'ID inválido.');
      if(existing===null&&!['etapas','subetapas'].includes(area))fail('O registro deve existir antes da edição em planilha.');
      if(existing!==null){if(seen.has(existing))fail('Registro repetido.');seen.add(existing)}
      const old=existing===null?null:repo.get(table,existing);
      if(existing!==null&&(!old||old.deleted_at))fail('Registro não encontrado ou excluído.');
      if(old&&work!==null&&Number(old.obra_id)!==work)fail('Registro pertence a outra obra.');
      if(old&&row.updated_at&&old.updated_at&&String(row.updated_at)!==String(old.updated_at))fail('Registro alterado desde a abertura da planilha. Atualize antes de salvar.');
      if(area==='financeiro'){
        if(company!==null&&Number(old.empresa_id)!==company)fail('A conta não pertence à empresa selecionada.');
        if(!['pendente','vencido'].includes(String(old.status||''))||db.prepare('SELECT 1 AS ok FROM pagamentos_conta WHERE conta_id=? LIMIT 1').get(existing))fail('A conta já tem movimento ou baixa e não pode ser editada em planilha.');
        if(old.origem_tipo&&old.origem_tipo!=='manual')fail('A conta foi gerada por outro módulo. Edite na origem.');
      }
      const patch=area==='orcamento'?budget(row):area==='financeiro'?finance(row):structure(area,row,old);
      if(area==='cronograma'&&Number(old.frente_id||0)!==patch.frente_id)fail('A etapa do cronograma deve ser alterada no formulário individual.');
      if(patch.frente_id){const front=repo.get('frentes_obra',patch.frente_id);if(!front||front.deleted_at||Number(front.obra_id)!==work)fail('A etapa vinculada não pertence à obra selecionada.')}
      const saved=repo.save(table,{...(existing===null?{}:{id:existing}),...(work===null?{}:{obra_id:work}),...patch});
      if(existing===null)concurrency.initialize(table,saved.id);else concurrency.bump(table,existing);
      ids.push(saved.id);
    }catch(error){throw Object.assign(new Error('Linha '+(index+1)+': '+(error?.message||error)),{sheet:true})}
  });
  return {updated:ids.length,ids};
}
