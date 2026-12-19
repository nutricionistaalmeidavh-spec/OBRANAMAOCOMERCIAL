export function assertDocumentWork(repository,document){
    const companyId=Number(document?.empresa_id),workId=Number(document?.obra_id)
    if(!Number.isSafeInteger(companyId)||companyId<=0)throw new Error('Empresa do documento não informada.')
    if(workId){
      const work=repository.get('obras',workId)
      if(!work||work.deleted_at||Number(work.empresa_id)!==companyId)throw new Error('Obra do documento deve pertencer à mesma empresa.')
    }
    const check=(table,id,label,workField='obra_id')=>{
      if(id===null||id===undefined||id==='')return
      const row=repository.get(table,Number(id))
      if(!row||row.deleted_at)throw new Error(`${label} do documento não encontrado.`)
      if(workId&&row[workField]!==undefined&&Number(row[workField])!==workId)throw new Error(`${label} deve pertencer à mesma obra.`)
    }
    check('frentes_obra',document.frente_id,'Frente')
    check('rdos',document.rdo_id,'RDO')
    check('medicoes',document.medicao_id,'Medição')
    check('contratos_obra',document.contrato_id,'Contrato')
    check('pedidos_compra',document.pedido_compra_id,'Pedido de compra')
    return true
  }

export function saveDocumentWithLinks(repository,savedFile,document){
      const savedDocument=repository.save('documentos',{...(document||{}),arquivo_id:savedFile.id})
      if(document?.rdo_id)repository.save('rdo_anexos',{rdo_id:Number(document.rdo_id),frente_id:document.frente_id||null,documento_id:savedDocument.id,legenda:document.titulo||null})
      if(document?.medicao_id)repository.save('medicao_anexos',{medicao_id:Number(document.medicao_id),documento_id:savedDocument.id,tipo:document.tipo||'comprovante'})
      if(document?.contrato_id)repository.save('contrato_anexos',{contrato_id:Number(document.contrato_id),documento_id:savedDocument.id,tipo:document.tipo||'contrato'})
      if(document?.pedido_compra_id)repository.save('pedido_compra_anexos',{pedido_compra_id:Number(document.pedido_compra_id),documento_id:savedDocument.id,tipo:document.tipo||'nota'})
  return savedDocument;
}
