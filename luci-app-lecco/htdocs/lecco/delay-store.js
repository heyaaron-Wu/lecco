// Native adapter IDs: historical Mihomo99e68e9 uses UUIDv6; current Meta also uses UUIDv4. No name/history-derived identity.
// In-memory only. Identity assertions are never invented from a display name.
export const DELAY_CONDITIONS=Object.freeze({url:'https://www.gstatic.com/generate_204',timeoutMs:1500,expectedStatus:204});
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\u0000-\u001f\u007f]/.test(v);
export function delayIdentity(node,context={},conditions=DELAY_CONDITIONS){
 if(!node||!valid(node.name)||!valid(node.type))return null;
 const proxyId=node.proxyId;if(typeof proxyId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[46][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(proxyId))return{key:JSON.stringify(['MIHOMO_OBJECT_UUID_V1',proxyId,node.providerName??null,node.name,node.type,conditions.url,conditions.timeoutMs,conditions.expectedStatus]),proxyId,verified:true,providerName:node.providerName??null,conditions:{...conditions},scope:'MIHOMO_OBJECT_GENERATION',configurationGeneration:proxyId};
 const provider=node.providerName??null,revision=node.providerRevision??null,runtime=context.runtimeEpoch??null,config=context.configEpoch??null;
 const verified=valid(runtime)&&valid(config)&&valid(provider)&&valid(revision);
 const epoch=verified?[runtime,config,provider,revision]:['UNVERIFIED_SNAPSHOT',String(context.snapshotEpoch??'unset'),runtime,config,provider,revision];
 return{key:JSON.stringify([...epoch,node.name,node.type,conditions.url,conditions.timeoutMs,conditions.expectedStatus]),verified,providerName:provider,conditions:{...conditions},scope:verified?'VERIFIED_GENERATION':'SNAPSHOT_ONLY',subjectKey:JSON.stringify([runtime,config,provider,revision,node.name,node.type,conditions.url,conditions.timeoutMs,conditions.expectedStatus])};
}
// This classifies uncertainty, NOT identity continuity. It must never authorize
// sharing, reuse, dispatch or committing an old result to a newer snapshot.
export const snapshotOnlyRefresh=(before,after)=>before?.scope==='SNAPSHOT_ONLY'&&after?.scope==='SNAPSHOT_ONLY'&&typeof before.subjectKey==='string'&&before.subjectKey===after.subjectKey;
export function createDelayStore({now=Date.now,ttlMs=30000,maxEntries=2048}={}){
 let nodes=new Map(),context={},conditions={...DELAY_CONDITIONS};const values=new Map();
 return{values,setSnapshot(data){nodes=new Map((data.nodes??[]).map(n=>[n.name,n]));context=data.identityContext??{snapshotEpoch:data.snapshotEpoch??'unset'};conditions={...(data.delayConditions??DELAY_CONDITIONS)};
  const current=new Set([...nodes.values()].map(n=>delayIdentity(n,context,conditions)?.key));for(const[key,row]of values)if(!current.has(key)&&!['testing','queued'].includes(row.state)){row.state='stale';row.identityChanged=true;}
 },identity(name){return delayIdentity(nodes.get(name),context,conditions);},
 get(name){const id=delayIdentity(nodes.get(name),context,conditions);if(!id)return null;const row=values.get(id.key);if(!row)return null;
  if(['fresh','measured'].includes(row.state)&&now()-row.at>=ttlMs)return{...row,state:'stale'};
  return row;},
 set(name,row,capturedIdentity){const id=capturedIdentity??delayIdentity(nodes.get(name),context,conditions);if(!id)return false;
  if(!values.has(id.key)&&values.size>=maxEntries){for(const[key,v]of values)if(!['testing','queued'].includes(v.state)){values.delete(key);break;}if(values.size>=maxEntries)return false;}
  const current=delayIdentity(nodes.get(name),context,conditions);if(!current||current.key!==id.key){const prior=values.get(id.key);values.set(id.key,prior?.accepted===true?{...prior,state:'stale',identityChanged:true}:{...row,state:'stale',accepted:false,identityChanged:true,identity:id});return false;}
  values.set(id.key,{...row,identity:id,conditions:{...conditions},...(['fresh','measured'].includes(row.state)?{accepted:true}:{}),...(row.state==='fresh'&&!id.verified?{state:'measured'}:{})});return true;},
 close(){values.clear();nodes.clear();}
 };
}
