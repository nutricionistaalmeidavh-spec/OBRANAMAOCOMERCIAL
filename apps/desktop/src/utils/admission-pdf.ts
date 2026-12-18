import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc=workerUrl

function bytes(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
function canvasImage(canvas:HTMLCanvasElement){return canvas.toDataURL('image/png')}
async function openPdf(base64:string){
  const task=pdfjs.getDocument({data:bytes(base64),isEvalSupported:false,disableAutoFetch:true,disableRange:true,disableStream:true,useSystemFonts:true,stopAtErrors:true})
  return task.promise
}
async function render(page:Awaited<ReturnType<Awaited<ReturnType<typeof openPdf>>['getPage']>>,max=1800){
  const natural=page.getViewport({scale:1})
  const scale=Math.min(2.5,max/Math.max(natural.width,natural.height))
  const viewport=page.getViewport({scale})
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height))
  const context=canvas.getContext('2d')
  if(!context)throw new Error('Renderização PDF indisponível.')
  await page.render({canvasContext:context,viewport}).promise
  return canvasImage(canvas)
}
export async function renderAdmissionPdfPage(pdf:string,page:number){
  const doc=await openPdf(pdf)
  try{return await render(await doc.getPage(page+1),1200)}finally{await doc.destroy()}
}
export async function prepareAdmissionPdf(pdf:string){
  const doc=await openPdf(pdf)
  try{
    const texts:string[]=[],images:string[]=[]
    let preview:string|null=null
    for(let index=1;index<=Math.min(3,doc.numPages);index++){
      const page=await doc.getPage(index)
      const content=await page.getTextContent()
      const lines=new Map<number,{x:number;text:string}[]>()
      for(const item of content.items){
        if(!('str' in item)||!item.str.trim())continue
        const y=Math.round(item.transform[5]/3)*3
        const row=lines.get(y)||[]
        row.push({x:item.transform[4],text:item.str});lines.set(y,row)
      }
      const text=[...lines.entries()].sort((a,b)=>b[0]-a[0]).map(([,row])=>row.sort((a,b)=>a.x-b.x).map(item=>item.text).join(' ')).join('\n')
      if(text.replace(/\s/g,'').length>=40)texts.push(text)
      else images.push(await render(page))
      if(index===1)preview=await render(page,1000)
    }
    return {directText:texts.join('\n').slice(0,200000),images,preview}
  }finally{await doc.destroy()}
}
export async function prepareAdmissionImage(source:string){
  const image=new Image();image.src=source;await image.decode()
  const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight))
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
  const context=canvas.getContext('2d')
  if(!context)throw new Error('Renderização de imagem indisponível.')
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height)
  return canvasImage(canvas)
}
