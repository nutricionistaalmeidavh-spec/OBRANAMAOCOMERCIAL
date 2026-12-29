import catalog from '../public/sistemas/products.json';
import { brazilDay } from './links-analytics';
import { validWhatsappEvent, WHATSAPP_CTA_ROUTES } from './whatsapp-attribution';

/** Only daily aggregated counters in existing kv_records. No migrations, IP, UA or cookies. */
const COLLECTION = 'artisys_marketing_daily_v1';
const allowed = new Set((catalog.products as Array<{slug:string}>).map(p=>p.slug));
const types = ['view','product_click','checkout_click','contact_click','gallery_click','marketplace_click','site_click','whatsapp_click','funnel_step'] as const;
export const DIAGNOSTIC_STEPS = ['page_open','quick_open','quick_started','quick_submitted','quick_error'] as const;
export const HOME_DESTINATIONS = [
  {id:'sistemas',label:'Sistemas'},
  {id:'academy',label:'ArtiSys Academy'},
  {id:'links',label:'Central de links'},
  {id:'contato',label:'Contato'},
  {id:'advocacia',label:'Página de advocacia'},
  {id:'ramo-obra',label:'Escolheu o ramo · Obra e instalações'},
  {id:'ramo-loja',label:'Escolheu o ramo · Loja com equipe na rua'},
  {id:'ramo-consultorio',label:'Escolheu o ramo · Clínica'},
  {id:'ramo-clinica',label:'Escolheu o ramo · Nutrição'},
  {id:'ramo-advocacia',label:'Escolheu o ramo · Advocacia'},
  {id:'ramo-restaurante',label:'Escolheu o ramo · Restaurante'},
  {id:'ramo-oficina',label:'Escolheu o ramo · Oficina'},
  {id:'ramo-outro',label:'Escolheu o ramo · Não achei o meu'},
  {id:'ramo-saude',label:'Abriu a escolha · Saúde'},
  {id:'ramo-outros',label:'Abriu a escolha · Outro ramo'},
  {id:'ramo-seguranca',label:'Abriu o card · Blindora'},
  {id:'ramo-agente',label:'Abriu o card · Agente Vendas'},
  {id:'blindora',label:'Blindora · Criar conta grátis'}
] as const;
const homeDestinations=new Set<string>(HOME_DESTINATIONS.map(x=>x.id));
/** Nova Vitrine ArtiSys (/vitrine, Worker artisys-vitrine): origem separada de /links e do catálogo /sistemas/. */
export const VITRINE_DESTINATIONS = [
  {id:'whatsapp',label:'WhatsApp'},
  {id:'produto-artisys',label:'Produto ArtiSys (compra)'},
  {id:'github',label:'GitHub (sistema gratuito)'},
  {id:'segmento-advocacia',label:'Soluções por segmento · Advocacia'},
  {id:'segmento-obra',label:'Soluções por segmento · Obra e instalações'},
  {id:'segmento-loja',label:'Soluções por segmento · Loja com equipe na rua'},
  {id:'segmento-clinica',label:'Soluções por segmento · Nutrição'},
  {id:'segmento-outro',label:'Soluções por segmento · Outro ramo'}
] as const;
const vitrineDestinations=new Set<string>(VITRINE_DESTINATIONS.map(x=>x.id));
/** Landing de serviços para advocacia (/advocacia/): origem própria, cliques por serviço. */
export const ADVOCACIA_DESTINATIONS = [
  {id:'whatsapp-geral',label:'WhatsApp geral'},
  {id:'whatsapp-site',label:'WhatsApp · Site jurídico'},
  {id:'whatsapp-prazos',label:'WhatsApp · Prazos, agenda e clientes'},
  {id:'whatsapp-gestao',label:'WhatsApp · Gestão do escritório'},
  {id:'whatsapp-documentos',label:'WhatsApp · Documentos por modelos'},
  {id:'whatsapp-portal',label:'WhatsApp · Portal do cliente'},
  {id:'whatsapp-crm',label:'WhatsApp · Primeiro atendimento'},
  {id:'previa',label:'Prévia de site jurídico'}
] as const;
const advocaciaDestinations=new Set<string>(ADVOCACIA_DESTINATIONS.map(x=>x.id));
type Type = typeof types[number];
type Data = {type:Type;product:string;destination?:string;cta?:string;step?:string};
type CountRow = {id:string;count:number|string};
type Db = {prepare:(sql:string)=>{bind:(...values:unknown[])=>{run:()=>Promise<unknown>;all:()=>Promise<{results?:CountRow[]}>}}};
type Env = {DB:Db};
type Authorize = ()=>Promise<Response>;
const emptyCounts = () => ({ views:0,productClicks:0,checkoutClicks:0,contactClicks:0,galleryClicks:0,marketplaceClicks:0 });
type CommercialType=Exclude<Type,'site_click'|'whatsapp_click'|'funnel_step'>;
const labels:Record<CommercialType,keyof ReturnType<typeof emptyCounts>> = {
  view:'views',product_click:'productClicks',checkout_click:'checkoutClicks',
  contact_click:'contactClicks',gallery_click:'galleryClicks',
  marketplace_click:'marketplaceClicks'
};
function shiftDay(day:string,days:number) {
  const value=new Date(day+'T00:00:00Z');value.setUTCDate(value.getUTCDate()+days);
  return value.toISOString().slice(0,10);
}
function json(body:unknown,status=200) {
  return new Response(JSON.stringify(body),{status,headers:{
    'content-type':'application/json; charset=utf-8','cache-control':'private, no-store',
    'x-content-type-options':'nosniff','referrer-policy':'no-referrer'
  }});
}
function validEvent(raw:unknown): raw is Data {
  if(!raw || typeof raw!=='object' || Array.isArray(raw)) return false;
  const event=raw as Record<string,unknown>;
  if(typeof event.type!=='string' || !types.includes(event.type as Type))return false;
  if(typeof event.product!=='string')return false;
  if(event.type==='whatsapp_click')return Object.keys(event).length===3 &&
    validWhatsappEvent(event.product,event.cta);
  if(event.type==='funnel_step')return Object.keys(event).length===3 &&
    event.product==='diagnostico' && typeof event.step==='string' &&
    (DIAGNOSTIC_STEPS as readonly string[]).includes(event.step);
  if(event.product==='home' || event.product==='vitrine' || event.product==='advocacia') {
    if(event.type==='view')return Object.keys(event).length===2;
    const allowedDestinations=event.product==='home'?homeDestinations:event.product==='vitrine'?vitrineDestinations:advocaciaDestinations;
    return event.type==='site_click' && Object.keys(event).length===3 &&
      typeof event.destination==='string' && allowedDestinations.has(event.destination);
  }
  if(Object.keys(event).length!==2)return false;
  if(event.product==='catalog')return event.type==='view';
  return allowed.has(event.product) && event.type!=='site_click';

}
export function summarizeMarketingAnalytics(
  rows:CountRow[],days:number,now:Date,
  products: Array<{slug:string;name:string}>
) {
  const today=brazilDay(now);
  const daily=Array.from({length:days},(_,i)=>({date:shiftDay(today,i+1-days),...emptyCounts()}));
  const dailyByDate=new Map(daily.map(row=>[row.date,row]));
  const productCounts=new Map(products.map(p=>[p.slug,{slug:p.slug,name:p.name,...emptyCounts()}]));
  const catalogCounts=emptyCounts();
  const summary=emptyCounts();
  const home={views:0,clicks:0,destinations:HOME_DESTINATIONS.map(x=>({...x,clicks:0}))};
  const homeDaily=Array.from({length:days},(_,i)=>({date:shiftDay(today,i+1-days),views:0,clicks:0}));
  const homeDates=new Map(homeDaily.map(x=>[x.date,x]));
  const vitrine={views:0,clicks:0,destinations:VITRINE_DESTINATIONS.map(x=>({...x,clicks:0}))};
  const vitrineDaily=Array.from({length:days},(_,i)=>({date:shiftDay(today,i+1-days),views:0,clicks:0}));
  const vitrineDates=new Map(vitrineDaily.map(x=>[x.date,x]));
  const advocacia={views:0,clicks:0,destinations:ADVOCACIA_DESTINATIONS.map(x=>({...x,clicks:0}))};
  const advocaciaDaily=Array.from({length:days},(_,i)=>({date:shiftDay(today,i+1-days),views:0,clicks:0}));
  const advocaciaDates=new Map(advocaciaDaily.map(x=>[x.date,x]));
  const whatsapp={total:0,byButton:Object.entries(WHATSAPP_CTA_ROUTES)
    .flatMap(([page,ctas])=>ctas.map(cta=>({page,cta,clicks:0})))};
  const whatsappDaily=Array.from({length:days},(_,i)=>({date:shiftDay(today,i+1-days),clicks:0}));
  const whatsappDates=new Map(whatsappDaily.map(x=>[x.date,x]));
  const diagnostic={total:0,stages:DIAGNOSTIC_STEPS.map(step=>({step,count:0}))};
  const diagnosticDaily=Array.from({length:days},(_,i)=>({date:shiftDay(today,i+1-days),events:0}));
  const diagnosticDates=new Map(diagnosticDaily.map(x=>[x.date,x]));
  for(const row of rows) {
    const match=/^(\d{4}-\d{2}-\d{2}):(view|product_click|checkout_click|contact_click|gallery_click|marketplace_click|site_click|whatsapp_click|funnel_step):([a-z0-9-]+)(?::([a-z0-9_-]+))?$/.exec(row.id);
    if(!match)continue;
    // Os cliques contados na página antiga do NutriDesk seguem no NutriWay.
    const type=match[2] as Type, product=match[3]==='nutridesk'?'nutriway':match[3],destination=match[4];
    const value=Math.max(0,Math.floor(Number(row.count)||0));
    if(!value)continue;
    if(type==='whatsapp_click' && destination) {
      const row=whatsapp.byButton.find(x=>x.page===product&&x.cta===destination);
      const day=whatsappDates.get(match[1]);
      if(row && day){row.clicks+=value;whatsapp.total+=value;day.clicks+=value;}
      continue;
    }
    if(type==='funnel_step' && product==='diagnostico' && destination) {
      const row=diagnostic.stages.find(x=>x.step===destination);
      const day=diagnosticDates.get(match[1]);
      if(row&&day){row.count+=value;diagnostic.total+=value;day.events+=value;}
      continue;
    }
    if(product==='home' || product==='vitrine' || product==='advocacia') {
      const source=product==='home'?home:product==='vitrine'?vitrine:advocacia;
      const target=(product==='home'?homeDates:product==='vitrine'?vitrineDates:advocaciaDates).get(match[1]);
      if(!target)continue;
      if(type==='view'&&!destination){source.views+=value;target.views+=value;}
      else if(type==='site_click'&&destination){
        const item=source.destinations.find(x=>x.id===destination);
        if(!item)continue;
        item.clicks+=value;source.clicks+=value;target.clicks+=value;
      }
      continue;
    }
    const targetDay=dailyByDate.get(match[1]);
    if(!targetDay || destination || !['view','product_click','checkout_click','contact_click','gallery_click','marketplace_click'].includes(type))continue;
    if(product!=='catalog' && !productCounts.has(product))continue;
    if(product==='catalog' && type!=='view')continue;
    const field=labels[type as CommercialType];
    targetDay[field]+=value;summary[field]+=value;
    if(product==='catalog')catalogCounts[field]+=value;
    else productCounts.get(product)![field]+=value;
  }
  return {
    days,timezone:'America/Sao_Paulo',summary,catalog:catalogCounts,home,homeDaily,vitrine,vitrineDaily,advocacia,advocaciaDaily,whatsapp,whatsappDaily,diagnostic,diagnosticDaily,
    products:[...productCounts.values()].sort((a,b)=>b.productClicks-a.productClicks || b.checkoutClicks-a.checkoutClicks || a.name.localeCompare(b.name,'pt-BR')),
    daily,
    note:'Dados first-party: aberturas registradas não são pessoas únicas. Cliques em comprar não são vendas. Home, /links, /vitrine, /advocacia/ e páginas comerciais (/sistemas/) são conjuntos separados; não equivalem a todo o domínio.'
  };
}
export async function handlePublicMarketingEvent(request:Request,env:Env,now=new Date()): Promise<Response|null> {
  if(new URL(request.url).pathname!=='/api/marketing/metrics')return null;
  if(request.method!=='POST')return json({error:'Método não permitido.'},405);
  const origin=request.headers.get('origin');
  const site=new URL(request.url).origin;
  const fetchSite=request.headers.get('sec-fetch-site');
  if((origin && origin!==site) || fetchSite==='cross-site')return json({error:'Origem não permitida.'},403);
  if(Number(request.headers.get('content-length')||0)>200)return json({error:'Evento inválido.'},400);
  let event:unknown;
  try {const body=await request.text();if(body.length>200)return json({error:'Evento inválido.'},400);event=JSON.parse(body);}
  catch{return json({error:'Evento inválido.'},400);}
  if(!validEvent(event))return json({error:'Evento inválido.'},400);
  const approved=event as Data;
  const key=brazilDay(now)+':'+approved.type+':'+approved.product+
    (approved.type==='site_click' ? ':'+approved.destination :
     approved.type==='whatsapp_click' ? ':'+approved.cta :
     approved.type==='funnel_step' ? ':'+approved.step : '');
  const date=now.toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO kv_records(collection,id,record_json,created_at,updated_at) VALUES(?,?,'{\"count\":1}',?,?) "+
      "ON CONFLICT(collection,id) DO UPDATE SET "+
      "record_json=json_set(kv_records.record_json,'$.count', "+
      "COALESCE(CAST(json_extract(kv_records.record_json,'$.count') AS INTEGER),0)+1), "+
      "updated_at=excluded.updated_at"
    ).bind(COLLECTION,key,date,date).run();
    return new Response(null,{status:204,headers:{'cache-control':'no-store'}});
  } catch {return json({error:'Métrica temporariamente indisponível.'},503);}
}
export async function handleOwnerMarketingAnalytics(
  request:Request, env:Env, authorize:Authorize, now=new Date()
): Promise<Response|null> {
  const url=new URL(request.url);
  if(url.pathname!=='/api/owner/marketing-analytics')return null;
  if(request.method!=='GET')return json({error:'Método não permitido.'},405);
  try {
    const response=await authorize();
    if(!response.ok || (await response.json() as {role?:string}).role!=='owner')
      return json({error:'Acesso restrito.'},403);
  } catch {return json({error:'Sessão inválida.'},403);}
  const rawDays=url.searchParams.get('days')??'30';
  if(!['7','30','90'].includes(rawDays))return json({error:'Período inválido.'},400);
  const days=Number(rawDays), today=brazilDay(now);
  try {
    const rows=await env.DB.prepare(
      "SELECT id, CAST(json_extract(record_json,'$.count') AS INTEGER) AS count "+
      "FROM kv_records WHERE collection=? AND id >= ? AND id < ?"
    ).bind(COLLECTION,shiftDay(today,1-days)+':',shiftDay(today,1)+':').all();
    return json(summarizeMarketingAnalytics(rows.results??[],days,now,catalog.products));
  } catch {return json({error:'Métricas temporariamente indisponíveis.'},503);}
}
