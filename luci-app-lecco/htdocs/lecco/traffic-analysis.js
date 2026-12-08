const DAY=86400000;
const date=day=>new Date(day*DAY).toISOString().slice(0,10);
const validBytes=value=>typeof value==='string'&&/^(0|[1-9]\d{0,29})$/.test(value);

export function weeklyUsage(data, count=12){
 const monday=day=>day-((day+3)%7+7)%7;
 const rows=new Map(data.days.filter(([,rx,tx])=>validBytes(rx)&&validBytes(tx)).map(([day,rx,tx])=>[day,[rx,tx]]));
 const end=monday(data.day), begin=end-(count-1)*7;
 const weeks=[];
 for(let start=begin;start<=end;start+=7){
  const last=Math.min(start+6,data.day),totals=[0n,0n];
  let observed=0;
  for(let day=start;day<=last;day++){
   const recorded=rows.get(day);if(!recorded)continue;
   observed++;
   for(let i=0;i<2;i++)totals[i]+=BigInt(recorded[i]);
  }
  weeks.push({date:date(start),end:date(last),value:observed?totals.map(String):undefined,
   observedDays:observed,calendarDays:last-start+1});
 }
 return weeks;
}

export function usageExport(packet,series,period){
 const rows=series.map(({date,end,value,observedDays,calendarDays})=>({
  start:date,end:end??date,recorded:!!value,downloadBytes:value?.[0]??null,uploadBytes:value?.[1]??null,
  ...(observedDays==null?{}:{observedDays,calendarDays})
 }));
 return {format:'LECCO-TRAFFIC-ANALYSIS-1',period,timezone:packet.timezone,source:packet.source,
  capturedAt:packet.lastSample??null,condition:packet.condition,persistence:packet.persistence,
  gaps:packet.data.gaps,unassignedBytes:packet.data.unassigned,rows};
}

export function usageCsv(report){
 const header=['period_start','period_end','recorded','download_bytes','upload_bytes','observed_days','calendar_days','timezone','source','gaps_at_snapshot','collector_state','storage_state'];
 const rows=report.rows.map(r=>[r.start,r.end,r.recorded,r.downloadBytes,r.uploadBytes,r.observedDays,r.calendarDays,report.timezone,report.source,report.gaps,report.condition,report.persistence]);
 return [header,...rows].map(row=>row.map(value=>value??'').join(',')).join('\r\n')+'\r\n';
}
