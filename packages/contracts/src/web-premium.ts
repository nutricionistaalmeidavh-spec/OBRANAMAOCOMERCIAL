/** Capability discovery is informational only. Never use client state as authorization. */
/** Desktop: dados só no computador. Mirror: web consulta. Bidirectional: web também edita. */
export type WebPremiumMode='desktop'|'mirror'|'bidirectional';
export type WebPremiumCapability={protocolVersion:1;compatible:boolean;authorized:boolean;pilotEnabled:boolean;operationalReady:boolean;writeEnabled:boolean;mode:WebPremiumMode};
export function webPremiumCapability(authorized:boolean,pilotEnabled:boolean,mode:unknown='desktop'):WebPremiumCapability{
  const open=authorized===true&&pilotEnabled===true,current:WebPremiumMode=open&&(mode==='mirror'||mode==='bidirectional')?mode:'desktop';
  return {protocolVersion:1,compatible:true,authorized:authorized===true,pilotEnabled:pilotEnabled===true,operationalReady:current!=='desktop',writeEnabled:current==='bidirectional',mode:current};
}
export function readWebPremiumCapability(value:unknown):WebPremiumCapability{
  const v=value&&typeof value==='object'?value as Record<string,unknown>:{};
  if(v.protocolVersion!==1||v.compatible!==true)return {protocolVersion:1,compatible:false,authorized:false,pilotEnabled:false,operationalReady:false,writeEnabled:false,mode:'desktop'};
  return webPremiumCapability(v.authorized===true,v.pilotEnabled===true,v.mode);
}
