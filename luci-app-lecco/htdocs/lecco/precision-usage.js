const dayMs=86400000;
const epochOffset=28800;
const units={GB:1000000000n,GiB:1073741824n};
export const bytesString=v=>typeof v==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(v);
export const validPair=v=>Array.isArray(v)&&v.length===2&&v.every(bytesString);
export const dateLabel=day=>new Date(day*dayMs).toISOString().slice(0,10);
export function unitBytes(value,unit){
 const raw=String(value).trim(),base=units[unit];
 if(!base||!/^\d{1,9}(\.\d{1,3})?$/.test(raw))return null;
 const [whole,fraction='']=raw.split('.');
 return (BigInt(whole)*base+BigInt(fraction||'0')*base/(10n**BigInt(fraction.length))).toString();
}
export function unitText(value,unit,digits=2){
 if(!units[unit])return '—';
 const divisor=units[unit],scaled=(BigInt(value)*10n**BigInt(digits)+divisor/2n)/divisor;
 const ten=10n**BigInt(digits);
 return (scaled/ten)+'.'+String(scaled%ten).padStart(digits,'0');
}
export function formatUsage(value,unit){return unitText(value,unit)+' '+unit;}
export function cycleBounds(day,dayOfMonth){
 const current=new Date(day*dayMs);
 if(!Number.isSafeInteger(day)||day<19723||day>47481||!Number.isInteger(dayOfMonth)||dayOfMonth<1||dayOfMonth>31)return null;
 const date=(year,month)=>{
  const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return Date.UTC(year,month,Math.min(last,dayOfMonth))/dayMs;
 };
 let year=current.getUTCFullYear(),month=current.getUTCMonth();
 if(day<date(year,month))month--;
 return [date(year,month),date(year,month+1)];
}
export const currentPacket=p=>p?.schema==='LECCO-USAGE-1'&&p.condition==='OK'&&p.persistence==='OK'&&
 Number.isInteger(p.ageSeconds)&&p.ageSeconds>=0&&p.ageSeconds<=75&&p.data&&Number.isSafeInteger(p.lastSample);
export function usageSince(packet,anchor){
 if(!currentPacket(packet)||!validPair(packet.data.total)||!validPair(anchor?.total)||packet.lastSample<anchor.wall)return null;
 const result=packet.data.total.map((v,i)=>BigInt(v)-BigInt(anchor.total[i]));
 return result.every(v=>v>=0n)?result:null;
}
export function planProjection(packet,plan){
 if(!currentPacket(packet)||!bytesString(plan?.quota)||plan.quota==='0'||!units[plan.unit])return null;
 const data=packet.data,bounds=cycleBounds(data.day,plan.day);
 if(!bounds||!Array.isArray(data.days))return null;
 const [start,next]=bounds,seen=new Set();
 let measured=0n;
 for(const [day,...values] of data.days){
  if(day<start||day>data.day)continue;
  if(!validPair(values)||seen.has(day))return null;
  seen.add(day);measured+=BigInt(values[0])+BigInt(values[1]);
 }
 const c=plan.calibration?.start===start?plan.calibration:null;
 if(!seen.size&&!c)return null;
 let used=measured,predictable=false,observedUsage=measured;
 const observed=packet.lastSample+epochOffset;
 let elapsed=observed-start*86400;
 if(c){
  if(!bytesString(c.value)||!bytesString(c.measured)||!Number.isInteger(c.wall)||packet.lastSample<c.wall||measured<BigInt(c.measured))return null;
  observedUsage=measured-BigInt(c.measured);used=BigInt(c.value)+observedUsage;
  elapsed=packet.lastSample-c.wall;
  let complete=Number.isSafeInteger(c.today)&&c.today>=start&&c.today<=data.day;
  for(let day=c.today;complete&&day<=data.day;day++)complete=seen.has(day);
  predictable=complete&&data.gaps===c.gaps;
 }else{
  predictable=seen.size===data.day-start+1&&data.gaps===0&&Number.isSafeInteger(data.since)&&
   data.since+epochOffset<=start*86400&&validPair(data.unassigned)&&data.unassigned.every(v=>v==='0');
 }
 const quota=BigInt(plan.quota),remaining=quota>used?quota-used:0n,over=used>quota?used-quota:0n;
 const secondsUntilEnd=Math.max(0,next*86400-observed);
 const prediction=predictable&&elapsed>=3*86400&&secondsUntilEnd>0&&observedUsage>0n?{
  endUsage:used+observedUsage*BigInt(secondsUntilEnd)/BigInt(elapsed),
  days:Number((remaining*BigInt(elapsed)*10n)/(observedUsage*86400n))/10
 }:null;
 return {start,next,used,quota,remaining,over,coverage:seen.size,totalDays:data.day-start+1,
  incomplete:!predictable,percent:Math.min(1000,Number(used*100n/quota)),prediction,
  forecastBasis:{recordedDays:seen.size,windowSeconds:Math.max(0,elapsed),calibrated:!!c}};
}
