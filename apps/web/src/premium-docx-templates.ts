import JSZip from 'jszip';
import {SaxesParser} from 'saxes';
import {createDocxTemplateCore} from '../../desktop/electron/services/docx-template-core.mjs';
import {customValues} from './premium-admission-template';
/** Mesmo leitor e preenchedor de Word do Desktop, rodando no navegador. */
export const docxTemplates=createDocxTemplateCore({JSZip,SaxesParser}) as {importDocxBytes(bytes:Uint8Array):Promise<string>;hasNativeDocx(html:string):boolean;stripNativeDocx(html:string):string;fillNativeDocx(html:string,resolve:(value:string)=>string):Promise<Uint8Array|null>};
const blank='________________';
export function resolveNativeText(value:string,employee:any,company:any,context:any={}){
 const values=customValues(employee,company,context) as Record<string,unknown>;
 return String(value).replace(/\{\{manual:([^}]+)\}\}/gi,(_match,label)=>Object.hasOwn(context.manualValues||{},label.trim().toLowerCase())?String(context.manualValues[label.trim().toLowerCase()]).slice(0,4000):blank)
  .replace(/\{\{([a-z_]+)\}\}/gi,(_match,key)=>String(values[key.toLowerCase()]??'').trim()||blank);
}
