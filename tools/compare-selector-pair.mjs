import fs from 'node:fs';

const fields=['nameHash','type','groupNativeIdHash','selectedHash','selectedNativeIdHash','membersHash','memberCount'];
function canonical(groups){
 return [...groups].sort((a,b)=>a.nameHash.localeCompare(b.nameHash)).map(row=>fields.map(field=>row[field]??null));
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function compareSelectorPair(before,projection,after){
 const a=before?.native,b=after?.native;
 const facts={
  nativeCounts:[a?.groups?.length??0,b?.groups?.length??0],projectionGroups:projection?.groups?.length??0,
  beforeSample:a?.receipts?.proxies?.endedUptimeMs??null,projectionSample:projection?.sample?.uptimeMs??null,
  afterSample:b?.receipts?.proxies?.beganUptimeMs??null,projectionReused:projection?.sample?.reused===true,
  sameNativeProcess:!!a&&!!b&&same(a.core,b.core),
 };
 if(before?.status!=='PASS'||after?.status!=='PASS'||projection?.status!=='PASS'||!facts.nativeCounts.every(Boolean)||!facts.projectionGroups){
  return {...facts,status:'INCOMPLETE',http:projection?.receipt?.httpStatus??null,code:projection?.receipt?.error??projection?.error??null};
 }
 const start=canonical(a.groups),end=canonical(b.groups),center=canonical(projection.groups);
 const nativeStable=facts.sameNativeProcess&&a.mode===b.mode&&same(start,end);
 const selectedFieldsMatch=a.mode===projection.mode&&same(start,center)&&same(center,end);
 const inside=Number.isSafeInteger(facts.projectionSample)&&facts.beforeSample<facts.projectionSample&&facts.projectionSample<facts.afterSample;
 const fresh=inside&&!facts.projectionReused&&projection.sample?.startedUptimeMs>=facts.beforeSample;
 return {...facts,nativeStable,selectedFieldsMatch,inside,
  status:!nativeStable?'NATIVE_CHANGED_DURING_PAIR':!fresh?'SAMPLE_TIME_NOT_COMPARABLE':
   selectedFieldsMatch?'PASS_COMPARABLE':'PROJECTION_DIVERGENCE_OBSERVED'};
}

if(process.argv.length===7&&process.argv[2]==='--record'){
 const [before,projection,after,out]=process.argv.slice(3);
 const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
 const result=compareSelectorPair(read(before),read(projection),read(after));
 fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(result));
}

