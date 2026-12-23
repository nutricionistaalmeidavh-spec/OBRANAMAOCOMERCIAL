import { useEffect, useState } from 'react'
import { Button, Field } from './ui'

type Mapping={field:string;target?:string;page?:number;x?:number;y?:number;size?:number}
export type PdfSpec={version:1;pdf:string;pages:{width:number;height:number;rotation:number}[];fields:string[];mappings:Mapping[]}
const PREFIX='<!--OBRA_PDF_TEMPLATE:'
export function readPdfSpec(value:string):PdfSpec|null{
  if(!value.startsWith(PREFIX))return null
  try{return JSON.parse(value.slice(PREFIX.length,-3)) as PdfSpec}catch{return null}
}
export const writePdfSpec=(spec:PdfSpec)=>PREFIX+JSON.stringify(spec).replace(/-->/g,'\\u002d\\u002d>')+'-->'

export default function PdfAdmissionTemplateEditor({spec,fields,labels,onChange}:{spec:PdfSpec;fields:string[];labels:Record<string,string>;onChange:(value:PdfSpec)=>void}){
  const [page,setPage]=useState(0),[field,setField]=useState(fields[0]||'nome_funcionario'),[size,setSize]=useState(10),[target,setTarget]=useState('')
  const [image,setImage]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false)
  const [x,setX]=useState(.1),[y,setY]=useState(.1)
  const actualPage=Math.min(page,spec.pages.length-1)
  useEffect(()=>{let active=true;setLoading(true);setImage('');setError('');import('../utils/admission-pdf').then(module=>module.renderAdmissionPdfPage(spec.pdf,actualPage)).then(value=>{if(active)setImage(value)}).catch(cause=>{if(active)setError(cause.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[spec.pdf,actualPage])
  const label=(key:string)=>labels[key]||key.replaceAll('_',' ')
  const addPosition=(px:number,py:number)=>{if(!Number.isFinite(px)||!Number.isFinite(py)||px<0||px>=1||py<=0||py>1||size<6||size>36||spec.pages[actualPage]?.rotation!==0)return;onChange({...spec,mappings:[...spec.mappings,{field,page:actualPage,x:px,y:py,size}]})}
  const addForm=()=>{if(!target)return;onChange({...spec,mappings:[...spec.mappings.filter(item=>item.target!==target),{field,target}]});setTarget('')}
  const remove=(index:number)=>onChange({...spec,mappings:spec.mappings.filter((_,i)=>i!==index)})
  return <div className="field field-wide">
    <strong>Mapear variáveis do PDF</strong><p>Use os campos existentes ou clique em um espaço vazio da página. O PDF original será preservado; texto fixo já impresso não é removido.</p>
    <div className="form-grid form-grid-3"><Field label="Variável"><select value={field} onChange={e=>setField(e.target.value)}>{fields.map(key=><option key={key} value={key}>{label(key)}</option>)}</select></Field><Field label="Página"><select value={actualPage} onChange={e=>setPage(Number(e.target.value))}>{spec.pages.map((_,index)=><option key={index} value={index}>Página {index+1}</option>)}</select></Field><Field label="Fonte (pt)"><input type="number" min="6" max="36" value={size} onChange={e=>setSize(Number(e.target.value))}/></Field></div>
    {spec.fields.length>0&&<div className="toolbar"><Field label="Campo preenchível existente"><select value={target} onChange={e=>setTarget(e.target.value)}><option value="">Selecione</option>{spec.fields.map(name=><option key={name}>{name}</option>)}</select></Field><Button type="button" variant="secondary" disabled={!target} onClick={addForm}>Associar campo</Button></div>}
    {loading&&<p role="status">Renderizando página localmente...</p>}{error&&<p role="alert">{error} Você ainda pode informar as coordenadas manualmente.</p>}
    {image&&<div style={{position:'relative',width:'min(100%,650px)',margin:'12px auto'}}><img src={image} alt={'Página '+(actualPage+1)} style={{display:'block',width:'100%',cursor:'crosshair'}} onClick={e=>{const rect=e.currentTarget.getBoundingClientRect();addPosition((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height)}}/>{spec.mappings.map((item,index)=>item.page===actualPage&&item.x!==undefined&&item.y!==undefined?<span key={index} style={{position:'absolute',left:(item.x*100)+'%',top:(item.y*100)+'%',background:'#fff1a8',color:'#503b00',fontSize:12,pointerEvents:'none',transform:'translateY(-100%)'}}>{label(item.field)}</span>:null)}</div>}
    {spec.pages[actualPage]?.rotation!==0?<p role="alert">Posicionamento livre não disponível em páginas rotacionadas; use campos preenchíveis.</p>:<div className="form-grid form-grid-3"><Field label="Horizontal (0–1)"><input type="number" min="0" max=".99" step=".01" value={x} onChange={e=>setX(Number(e.target.value))}/></Field><Field label="Vertical (0–1)"><input type="number" min=".01" max="1" step=".01" value={y} onChange={e=>setY(Number(e.target.value))}/></Field><Button type="button" variant="secondary" onClick={()=>addPosition(x,y)}>Adicionar posição</Button></div>}
    <div className="table-wrap"><table className="data-table"><thead><tr><th>Variável</th><th>Destino</th><th/></tr></thead><tbody>{spec.mappings.map((item,index)=><tr key={index}><td>{label(item.field)}</td><td>{item.target||('Página '+((item.page??0)+1)+' · '+Math.round((item.x??0)*100)+'%, '+Math.round((item.y??0)*100)+'%')}</td><td><Button type="button" variant="ghost" onClick={()=>remove(index)}>Remover</Button></td></tr>)}</tbody></table></div>
    {!spec.mappings.length&&<p role="alert">Associe pelo menos uma variável antes de salvar.</p>}
  </div>
}
