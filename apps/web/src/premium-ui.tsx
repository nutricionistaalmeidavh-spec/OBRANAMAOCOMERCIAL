import * as React from 'react';
import {CheckCircle2,CircleAlert,FileUp} from 'lucide-react';
/** Área de arquivo: arrastar ou clicar. O campo nativo continua ali para teclado e leitor de tela. */
export function FileDrop({label,hint,accept,multiple=false,capture,disabled=false,icon,compact=false,onFiles}:{label:string;hint?:string;accept?:string;multiple?:boolean;capture?:'environment';disabled?:boolean;icon?:React.ReactNode;compact?:boolean;onFiles:(files:File[])=>void}){
 const [over,setOver]=React.useState(false);
 return <div className={'file-drop'+(compact?' is-compact':'')+(over?' is-over':'')+(disabled?' is-disabled':'')} onDragOver={event=>{event.preventDefault();if(!disabled)setOver(true)}} onDragLeave={()=>setOver(false)} onDrop={event=>{event.preventDefault();setOver(false);const files=[...event.dataTransfer.files];if(!disabled&&files.length)onFiles(multiple?files:files.slice(0,1))}}>
  {icon||<FileUp size={20}/>}<span aria-hidden="true"><strong>{label}</strong>{hint&&<small>{hint}</small>}</span>
  <input type="file" aria-label={label} accept={accept} multiple={multiple} capture={capture} disabled={disabled} onChange={event=>{const files=[...(event.target.files||[])];event.target.value='';if(files.length)onFiles(files)}}/>
 </div>;
}
export function Feedback({error,message}:{error?:string;message?:string}){
 return <>{error&&<p role="alert" className="premium-feedback is-error"><CircleAlert size={17}/><span>{error}</span></p>}{message&&<p role="status" className="premium-feedback"><CheckCircle2 size={17}/><span>{message}</span></p>}</>;
}
/** Etapa numerada: a ordem importa, porque cada passo libera o seguinte. */
export function Step({number,title,description,done=false,locked=false,children}:{number:number;title:string;description?:string;done?:boolean;locked?:boolean;children?:React.ReactNode}){
 return <section className={'card premium-step'+(done?' is-done':'')+(locked?' is-locked':'')} aria-label={title}>
  <span className="premium-step-number" aria-hidden="true">{number}</span>
  <div className="premium-step-body"><h2>{title}</h2>{description&&<p>{description}</p>}{!locked&&children}</div>
 </section>;
}
const columns:Record<string,string>={descricao:'Descrição',competencia:'Competência',codigo:'Código',endereco:'Endereço',responsavel:'Responsável',data_inicio:'Data de início',data_fim:'Data de término',previsao_termino:'Previsão de término',valor_unitario:'Valor unitário',frente:'Etapa da obra',etapa:'Etapa do cronograma',local:'Local',cpf:'CPF',cnpj:'CNPJ',email:'E-mail',salario:'Salário',nota_fiscal:'Nota fiscal',numero:'Número',retencao:'Retenção',periodo_inicio:'Início do período',periodo_fim:'Fim do período',impacto_prazo_dias:'Impacto no prazo (dias)',funcionario:'Funcionário',saida:'Saída',observacoes:'Observações',titulo:'Título',razao_social:'Razão social',documento:'CPF/CNPJ',status:'Situação'};
/** Nome da coluna como a pessoa lê. O nome técnico continua valendo no modelo e na planilha. */
export const columnLabel=(key:string)=>{const text=key.replaceAll('_',' ');return columns[key]||text.charAt(0).toLocaleUpperCase('pt-BR')+text.slice(1)};
