/** Capability discovery is informational only. Never use client state as authorization. */
export type WebPremiumCapability={protocolVersion:1;compatible:boolean;authorized:boolean;pilotEnabled:boolean;operationalReady:false};
export function webPremiumCapability(authorized:boolean,pilotEnabled:boolean):WebPremiumCapability{
  return {protocolVersion:1,compatible:true,authorized:authorized===true,pilotEnabled:pilotEnabled===true,operationalReady:false};
}
export function readWebPremiumCapability(value:unknown):WebPremiumCapability{
  const v=value&&typeof value==='object'?value as Record<string,unknown>:{};
  if(v.protocolVersion!==1||v.compatible!==true)return {protocolVersion:1,compatible:false,authorized:false,pilotEnabled:false,operationalReady:false};
  return webPremiumCapability(v.authorized===true,v.pilotEnabled===true);
}
