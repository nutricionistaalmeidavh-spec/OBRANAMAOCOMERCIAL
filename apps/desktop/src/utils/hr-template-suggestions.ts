export type FieldSuggestion={field:string;value:string;start:number;end:number}

const rules:{field:string;pattern:RegExp}[]=[
  {field:'cpf',pattern:/\bCPF\s*[:\-]?\s*(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/giu},
  {field:'cnpj',pattern:/\bCNPJ\s*[:\-]?\s*(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})\b/giu},
  {field:'rg',pattern:/\bRG\s*[:\-]?\s*([0-9.]{5,14}-?[0-9Xx])\b/giu},
  {field:'cep',pattern:/\bCEP\s*[:\-]?\s*(\d{5}-?\d{3})\b/giu},
  {field:'admissao',pattern:/\b(?:data de admissão|admissão|admitido em|admitida em)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})\b/giu},
  {field:'data_nascimento',pattern:/\b(?:data de nascimento|nascimento)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})\b/giu},
  {field:'experiencia_fim',pattern:/\b(?:término da experiência|fim da experiência)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})\b/giu},
  {field:'salario',pattern:/\b(?:salário(?:-base| mensal)?|remuneração)\s*[:\-]?\s*(R\$\s*[\d.]+,\d{2})/giu},
  {field:'nome_funcionario',pattern:/\b(?:nome (?:do funcionário|da funcionária|do empregado|da empregada|do colaborador|da colaboradora))\s*:\s*([\p{L}][\p{L} .'-]{3,80})(?=\s*(?:[;,\n]|$))/giu}
]
export function suggestTextVariables(text:string):FieldSuggestion[]{
  const found:FieldSuggestion[]=[]
  for(const {field,pattern} of rules){
    for(const match of text.matchAll(pattern)){
      const value=match[1]?.trim()
      if(!value)continue
      const start=(match.index??0)+match[0].lastIndexOf(value)
      const end=start+value.length
      if(found.some(item=>start<item.end&&end>item.start))continue
      found.push({field,value,start,end})
    }
  }
  return found.sort((a,b)=>a.start-b.start)
}

export type HtmlFieldSuggestion=FieldSuggestion&{node:number}
export function textNodes(doc:Document){
  const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT)
  const nodes:Text[]=[]
  while(walker.nextNode()){
    const node=walker.currentNode as Text
    if(!node.parentElement?.closest('script,style,textarea,template,noscript'))nodes.push(node)
  }
  return nodes
}
export function suggestHtmlVariables(html:string):HtmlFieldSuggestion[]{
  const doc=new DOMParser().parseFromString(html,'text/html')
  return textNodes(doc).flatMap((node,index)=>suggestTextVariables(node.data).map(item=>({...item,node:index}))).slice(0,100)
}
export function applyHtmlSuggestion(html:string,item:HtmlFieldSuggestion):string{
  const doc=new DOMParser().parseFromString(html,'text/html')
  const node=textNodes(doc)[item.node]
  if(!node||node.data.slice(item.start,item.end)!==item.value||!suggestTextVariables(node.data).some(match=>match.field===item.field&&match.start===item.start&&match.end===item.end))throw new Error('A sugestão mudou. Revise o conteúdo novamente.')
  node.data=node.data.slice(0,item.start)+'{{'+item.field+'}}'+node.data.slice(item.end)
  return /<html[\s>]/i.test(html)?'<!doctype html>'+doc.documentElement.outerHTML:doc.body.innerHTML
}

export type TextRange={startNode:number;startOffset:number;endNode:number;endOffset:number;text:string}
export function applyHtmlRange(html:string,range:TextRange,field:string):string{
  if(!/^[a-z_]+$/.test(field))throw new Error('Variável inválida.')
  const doc=new DOMParser().parseFromString(html,'text/html'),nodes=textNodes(doc)
  const {startNode,startOffset,endNode,endOffset,text}=range
  if(startNode<0||endNode<startNode||endNode>=nodes.length||startOffset<0||endOffset<0||startOffset>nodes[startNode].length||endOffset>nodes[endNode].length)throw new Error('Seleção inválida.')
  const selected=nodes.slice(startNode,endNode+1).map((node,index,array)=>node.data.slice(index===0?startOffset:0,index===array.length-1?endOffset:undefined)).join('')
  if(!selected.trim()||selected!==text||selected.includes('{{')||selected.includes('}}'))throw new Error('Seleção alterada ou contém uma variável. Selecione o texto novamente.')
  const marker='{{'+field+'}}'
  if(startNode===endNode)nodes[startNode].data=nodes[startNode].data.slice(0,startOffset)+marker+nodes[startNode].data.slice(endOffset)
  else{
    nodes[startNode].data=nodes[startNode].data.slice(0,startOffset)+marker
    for(let i=startNode+1;i<endNode;i++)nodes[i].data=''
    nodes[endNode].data=nodes[endNode].data.slice(endOffset)
  }
  return /<html[\s>]/i.test(html)?'<!doctype html>'+doc.documentElement.outerHTML:doc.body.innerHTML
}
