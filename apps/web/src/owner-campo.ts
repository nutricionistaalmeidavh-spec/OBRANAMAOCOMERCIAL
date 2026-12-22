/** Instalações do Campo e Rastreio dentro da Central ArtiSys. */
type Sinal={versao:string;nicho:string;url:string;usuarios:number;aparelhos:number;posicoes24h:number;ordens30d:number;bancoBytes:number;arquivosBytes:number;backupEm:string|null;recebidoEm:string};
type Instalacao={id:string;nome:string;plano:string;contato:string;criadaEm:string;situacao:'no_ar'|'sem_sinal'|'aguardando'|'revogada';alertas:string[];ultimo:Sinal|null};
type Payload={instalacoes:Instalacao[];versaoMaisNova:string|null;resumo:{total:number;noAr:number;semSinal:number;comAlerta:number}};
type OwnerApi={get:<T=any>(path:string)=>Promise<{data:T}>;put:<T=any>(path:string,body:unknown)=>Promise<{data:T}>;post:<T=any>(path:string,body:unknown)=>Promise<{data:T}>};
const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const when=(value:string|null)=>value?new Date(value).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}):'Nunca';
const size=(bytes:number)=>bytes<1e6?`${Math.max(1,Math.round(bytes/1e3))} KB`:`${(bytes/1e6).toLocaleString('pt-BR',{maximumFractionDigits:1})} MB`;
const labels={no_ar:'No ar',sem_sinal:'Sem sinal',aguardando:'Aguardando ligação',revogada:'Desligada'} as const;
const plans=['Essencial','Profissional','Empresarial','Demonstração'];
const planOptions=(selected='')=>plans.map(p=>`<option ${p===selected?'selected':''}>${p}</option>`).join('');
const fields=(item?:Instalacao)=>`<label>Empresa<input name="nome" required minlength="2" maxlength="120" value="${esc(item?.nome)}"></label><label>Plano<select name="plano">${planOptions(item?.plano)}</select></label><label>Contato<input name="contato" maxlength="180" placeholder="WhatsApp ou e-mail" value="${esc(item?.contato)}"></label>`;

export function ownerCampoSection(){return `<section class="owner-section owner-campo" data-owner-campo>
  <div class="owner-section-head"><div><span class="owner-eyebrow">CENTRAL ARTISYS · CAMPO</span><h2>Campo e Rastreio</h2><p>Saúde de cada instalação. Só números técnicos chegam aqui: ordens, clientes, fotos e posições ficam no sistema de cada empresa.</p></div></div>
  <div class="owner-campo-montador"><div><strong>Montar e publicar clientes</strong><p>Logo, cor, serviços, campos e o que mais foi combinado. O sistema já chega pronto na conta do cliente.</p></div><a class="owner-primary" href="/api/owner/campo/montador">Abrir montador</a></div>
  <details class="owner-campo-new"><summary>Cadastrar instalação feita por fora</summary><form data-campo-form>${fields()}<button type="submit" class="owner-primary">Cadastrar e gerar chave</button></form></details>
  <div data-campo-key hidden></div><p role="status" aria-live="polite" data-campo-message></p>
  <div data-campo-content><p role="status">Carregando instalações…</p></div>
</section>`}

function card(item:Instalacao){
  const s=item.ultimo,fact=(label:string,value:string|number)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
  const safeUrl=s&&/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(s.url)?s.url:'';
  return `<article class="owner-campo-card" data-campo-id="${esc(item.id)}"><div class="owner-campo-head"><div><h3>${esc(item.nome)}</h3><small>${esc([item.plano,s?.nicho,item.contato].filter(Boolean).join(' · '))}</small></div><span class="owner-campo-state is-${item.situacao}">${labels[item.situacao]}</span></div>
    ${item.alertas.length?`<ul class="owner-campo-alerts">${item.alertas.map(a=>`<li>${esc(a)}</li>`).join('')}</ul>`:''}
    ${s?`<dl>${fact('Versão',s.versao)}${fact('Último sinal',when(s.recebidoEm))}${fact('Última cópia',when(s.backupEm))}${fact('Pessoas',s.usuarios)}${fact('Celulares',s.aparelhos)}${fact('Posições em 24 h',s.posicoes24h.toLocaleString('pt-BR'))}${fact('Ordens em 30 dias',s.ordens30d)}${fact('Banco',size(s.bancoBytes))}${fact('Arquivos',size(s.arquivosBytes))}</dl>`:'<p>Cole a chave no sistema do cliente, em Dados e suporte, para começar a receber o sinal.</p>'}
    <div class="owner-campo-actions">${safeUrl?`<a class="owner-secondary" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">Abrir sistema</a>`:''}<button type="button" class="owner-secondary" data-campo-rotate>${item.situacao==='revogada'?'Religar com nova chave':'Gerar nova chave'}</button>${item.situacao==='revogada'?'':'<button type="button" class="owner-secondary" data-campo-revoke>Desligar</button>'}</div>
    <details><summary>Editar cadastro</summary><form data-campo-edit>${fields(item)}<button type="submit" class="owner-secondary">Salvar</button></form></details></article>`;
}

export async function bindOwnerCampo(api:OwnerApi){
  const root=document.querySelector<HTMLElement>('[data-owner-campo]');if(!root)return;
  const content=root.querySelector<HTMLElement>('[data-campo-content]')!,message=root.querySelector<HTMLElement>('[data-campo-message]')!,keyBox=root.querySelector<HTMLElement>('[data-campo-key]')!;
  let items:Instalacao[]=[];
  const load=async()=>{
    try{
      const {data}=await api.get<Payload>('/api/owner/campo');if(!root.isConnected)return;
      items=Array.isArray(data.instalacoes)?data.instalacoes:[];const r=data.resumo||{total:0,noAr:0,semSinal:0,comAlerta:0};
      content.innerHTML=`<div class="owner-campo-metrics"><div><small>Instalações</small><strong>${esc(r.total)}</strong></div><div><small>No ar</small><strong>${esc(r.noAr)}</strong></div><div><small>Sem sinal</small><strong>${esc(r.semSinal)}</strong></div><div><small>Com alerta</small><strong>${esc(r.comAlerta)}</strong></div></div>${items.length?`<div class="owner-campo-list">${items.map(card).join('')}</div>`:'<p>Nenhuma instalação cadastrada.</p>'}`;
    }catch(error){if(root.isConnected)content.innerHTML=`<p role="alert">${esc((error as Error).message||'Não foi possível consultar as instalações agora.')}</p>`}
  };
  const showKey=(name:string,key:string)=>{
    keyBox.hidden=false;keyBox.innerHTML=`<div class="owner-campo-key"><strong>Chave de ${esc(name)}</strong><p>Aparece só agora. No sistema do cliente, abra Dados e suporte, Central ArtiSys, e cole.</p><code>${esc(key)}</code><button type="button" class="owner-secondary" data-campo-copy>Copiar chave</button></div>`;
    keyBox.querySelector<HTMLButtonElement>('[data-campo-copy]')!.onclick=async event=>{const button=event.currentTarget as HTMLButtonElement;await navigator.clipboard.writeText(key);button.textContent='Copiada'};
  };
  const run=async(button:HTMLButtonElement|null,task:()=>Promise<string>)=>{
    if(button?.disabled)return;if(button)button.disabled=true;message.textContent='';
    try{message.textContent=await task();await load()}catch(error){message.textContent=(error as Error).message||'Não foi possível concluir.'}finally{if(button)button.disabled=false}
  };
  const values=(form:HTMLFormElement)=>{const data=new FormData(form);return{nome:String(data.get('nome')||''),plano:String(data.get('plano')||''),contato:String(data.get('contato')||'')}};
  root.addEventListener('submit',event=>{
    event.preventDefault();const form=event.target as HTMLFormElement,button=form.querySelector<HTMLButtonElement>('button[type="submit"]'),body=values(form);
    if(form.matches('[data-campo-form]'))void run(button,async()=>{const {data}=await api.post<{chave:string}>('/api/owner/campo',body);showKey(body.nome,data.chave);form.reset();return 'Instalação cadastrada.'});
    if(form.matches('[data-campo-edit]')){const item=items.find(x=>x.id===form.closest<HTMLElement>('[data-campo-id]')?.dataset.campoId);if(item)void run(button,async()=>{await api.put(`/api/owner/campo/${item.id}`,{...body,status:item.situacao==='revogada'?'revoked':'active'});return 'Cadastro salvo.'})}
  });
  root.addEventListener('click',event=>{
    const button=(event.target as Element).closest<HTMLButtonElement>('[data-campo-rotate],[data-campo-revoke]');if(!button)return;
    const item=items.find(x=>x.id===button.closest<HTMLElement>('[data-campo-id]')?.dataset.campoId);if(!item)return;
    if(button.matches('[data-campo-rotate]')){if(window.confirm(`Gerar nova chave para ${item.nome}? A chave anterior para de funcionar.`))void run(button,async()=>{const {data}=await api.post<{chave:string}>(`/api/owner/campo/${item.id}/chave`,{});showKey(item.nome,data.chave);return 'Nova chave gerada.'})}
    else if(window.confirm(`Desligar ${item.nome} da Central? O sistema do cliente continua funcionando.`))void run(button,async()=>{await api.put(`/api/owner/campo/${item.id}`,{nome:item.nome,plano:item.plano,contato:item.contato,status:'revoked'});return 'Instalação desligada da Central.'});
  });
  await load();
}
