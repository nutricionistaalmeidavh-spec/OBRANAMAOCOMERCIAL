/** Edição em lote: sempre no modo local; na web, quando o servidor informa que aceita. */
export const batchEditing=(storage?:{state:string;batchEditing?:boolean}|null)=>
  !!storage&&(['local','migration-required'].includes(storage.state)||storage.batchEditing===true)
