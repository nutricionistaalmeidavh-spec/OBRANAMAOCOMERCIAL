import * as React from 'react'
type RegistryRow={id:number|string;razao_social?:string;nome_fantasia?:string;nome?:string;cnpj?:string;documento?:string;email?:string;telefone?:string;status?:string}
type Props={rows:RegistryRow[];company:boolean;renderStatus?:(value:string)=>React.ReactNode;renderActions?:(row:RegistryRow)=>React.ReactNode}
export function RegistryTable({rows,company,renderStatus,renderActions}:Props){
  return <div className="table-wrap"><table className="data-table"><thead><tr><th>Nome</th><th>Documento</th><th>Contato</th>{company&&<th>Status</th>}{renderActions&&<th aria-label="Ações"/>}</tr></thead><tbody>{rows.map(row=><tr key={row.id}><td><strong>{row.nome_fantasia||row.razao_social||row.nome}</strong>{row.razao_social&&row.nome_fantasia&&<small style={{display:'block',color:'#8993a3'}}>{row.razao_social}</small>}</td><td>{row.cnpj||row.documento||'—'}</td><td>{row.email||row.telefone||'—'}</td>{company&&<td>{renderStatus?renderStatus(row.status||''):row.status||'—'}</td>}{renderActions&&<td>{renderActions(row)}</td>}</tr>)}</tbody></table></div>
}
