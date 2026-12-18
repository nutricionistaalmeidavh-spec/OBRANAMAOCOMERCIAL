const fs=require('node:fs')
const path=require('node:path')
const {createRequire}=require('node:module')
const root=path.resolve(__dirname,'..')
const dest=path.join(root,'build','rh-ocr')
fs.rmSync(dest,{recursive:true,force:true})
fs.mkdirSync(dest,{recursive:true})
fs.writeFileSync(path.join(dest,'package.json'),'{"private":true}')
const seen=new Set()
function resolvePackage(req,name){
  try{return path.dirname(req.resolve(name+'/package.json'))}catch{}
  let dir=path.dirname(req.resolve(name))
  while(dir!==path.dirname(dir)){
    const file=path.join(dir,'package.json')
    if(fs.existsSync(file)&&JSON.parse(fs.readFileSync(file,'utf8')).name===name)return dir
    dir=path.dirname(dir)
  }
  throw Error('Dependência não resolvida: '+name)
}
function stage(req,name,parent){
  const source=resolvePackage(req,name),manifest=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8'))
  let target=path.join(dest,'node_modules',name)
  if(fs.existsSync(target)){
    const existing=JSON.parse(fs.readFileSync(path.join(target,'package.json'),'utf8'))
    if(existing.version===manifest.version)return
    target=path.join(parent,'node_modules',name)
  }
  if(seen.has(target))return
  seen.add(target)
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.cpSync(source,target,{recursive:true,filter:entry=>path.basename(entry)!=='node_modules'})
  const nested=createRequire(path.join(source,'package.json'))
  for(const dependency of Object.keys(manifest.dependencies||{}))stage(nested,dependency,target)
}
const req=createRequire(path.join(root,'package.json'))
stage(req,'tesseract.js',dest)
stage(req,'@tesseract.js-data/por',dest)
const lang=path.join(dest,'node_modules','@tesseract.js-data','por','4.0.0_best_int','por.traineddata.gz')
if(!fs.existsSync(lang))throw Error('Idioma português do OCR não foi empacotado.')
console.log('OCR offline empacotado.')
