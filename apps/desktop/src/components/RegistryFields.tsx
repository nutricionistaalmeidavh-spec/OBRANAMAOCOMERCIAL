import * as React from 'react'
export const registryFields={
 empresas:['razao_social','nome_fantasia','cnpj','telefone','email','endereco','observacoes'],
 clientes:['nome','documento','telefone','email','observacoes'],
 fornecedores:['nome','documento','telefone','email','observacoes']
} as const
export type RegistryKind=keyof typeof registryFields
const labels:Record<string,string>={razao_social:'Razão social',nome_fantasia:'Nome fantasia',cnpj:'CNPJ',telefone:'Telefone',email:'E-mail',endereco:'Endereço',observacoes:'Observações',nome:'Nome',documento:'CPF/CNPJ'}
export function RegistryFields({kind,value,onChange}:{kind:RegistryKind;value:Record<string,unknown>;onChange:(next:Record<string,unknown>)=>void}){
 return <>{registryFields[kind].map(field=>{
   const required=field==='razao_social'||field==='nome',wide=field==='endereco'||field==='observacoes';
   const text=String(value?.[field]??'');
   return <label className={'field'+(wide?' field-wide':'')} key={field}><span>{labels[field]}{required?' *':''}</span>{field==='observacoes'?<textarea value={text} onChange={e=>onChange({...value,[field]:e.target.value})}/>:<input required={required} type={field==='email'?'email':'text'} value={text} onChange={e=>onChange({...value,[field]:e.target.value})}/>}</label>
 })}</>
}
