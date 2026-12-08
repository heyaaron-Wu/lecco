const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,ks)=>plain(v)&&Object.keys(v).sort().join('|')===[...ks].sort().join('|');
const int=(v,max=1e12)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const iface=v=>typeof v==='string'&&v!=='.'&&v!=='..'&&/^[A-Za-z0-9_.:-]{1,15}$/.test(v);
const ipv4=v=>v===null||typeof v==='string'&&v.split('.').length===4&&v.split('.').every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&+n<=255);
const link=v=>exact(v,['device','carrier','operstate'])&&iface(v.device)&&[null,0,1].includes(v.carrier)&&[null,'unknown','notpresent','down','lowerlayerdown','testing','dormant','up'].includes(v.operstate);
const route=v=>exact(v,['device','gateway','metric','flags'])&&iface(v.device)&&ipv4(v.gateway)&&int(v.metric,2147483647)&&int(v.flags,4294967295);
const routeKey=r=>JSON.stringify([r.device,r.gateway,r.metric,r.flags]);
export function validateUplink(v){
 const keys=['schema','source','scope','freshness','state','code','routes','preferred','selectedLink','usbLinks','usbLinksComplete','startedUptimeMs','uptimeMs'];
 if(!exact(v,keys)||v.schema!=='LECCO-UPLINK-1'||v.source!=='OpenWrt kernel read-only'||v.scope!=='MAIN_IPV4_DEFAULT_NOT_POLICY_LOOKUP'||!['UNKNOWN','NONE','AMBIGUOUS','PREFERRED_MAIN_DEFAULT'].includes(v.state)||![null,'ROUTE_READ_UNAVAILABLE','ROUTE_SCHEMA','ROUTE_LIMIT','NO_UP_MAIN_DEFAULT','EQUAL_METRIC_DEFAULTS','REJECT_MAIN_DEFAULT','CLOCK','SAMPLE_WINDOW_EXCEEDED','UNSUPPORTED_ROUTE_FLAGS'].includes(v.code)||!Array.isArray(v.routes)||v.routes.length>8||v.routes.some(r=>!route(r))||!Array.isArray(v.usbLinks)||v.usbLinks.length>8||v.usbLinks.some(l=>!link(l)||!/^usb\d{1,3}$/.test(l.device))||typeof v.usbLinksComplete!=='boolean')return null;
 if(!['UNKNOWN','CURRENT'].includes(v.freshness)||(v.state==='UNKNOWN')!==(v.freshness==='UNKNOWN'))return null;
 if(v.routes.some(r=>(r.flags&~515)!==0))return null;
 if(new Set(v.usbLinks.map(x=>x.device)).size!==v.usbLinks.length)return null;
 if(v.code==='CLOCK'){if(v.state!=='UNKNOWN'||v.uptimeMs!==null||v.startedUptimeMs!==null)return null;}
 else if(!int(v.startedUptimeMs)||!int(v.uptimeMs)||v.uptimeMs<v.startedUptimeMs)return null;
 if(v.code!=='CLOCK'&&v.uptimeMs-v.startedUptimeMs>1000&&v.code!=='SAMPLE_WINDOW_EXCEEDED')return null;
 if(v.state==='PREFERRED_MAIN_DEFAULT'){
  if(v.code!==null||!route(v.preferred)||!link(v.selectedLink)||v.selectedLink.device!==v.preferred.device)return null;
  const active=v.routes.filter(r=>(r.flags&1)!==0);const min=Math.min(...active.map(r=>r.metric));const best=active.filter(r=>r.metric===min);
  if(best.length!==1||(best[0].flags&512)!==0||routeKey(best[0])!==routeKey(v.preferred))return null;
 }else if(v.preferred!==null||v.selectedLink!==null)return null;
 const active=v.routes.filter(r=>(r.flags&1)!==0),minimum=Math.min(...active.map(r=>r.metric)),best=active.filter(r=>r.metric===minimum);
 if(v.state==='NONE'&&(v.code!=='NO_UP_MAIN_DEFAULT'||active.length))return null;
 if(v.state==='AMBIGUOUS'&&(v.code!=='EQUAL_METRIC_DEFAULTS'||best.length<2))return null;
 if(v.state==='UNKNOWN'&&(v.code==='REJECT_MAIN_DEFAULT'?best.length!==1||!(best[0].flags&512):v.routes.length!==0))return null;
 return structuredClone(v);
}
export function uplinkPresentation(value){
 const v=value?validateUplink(value):null,raw=v?.state??'UNKNOWN',dev=v?.preferred?.device,carrier=v?.selectedLink?.carrier;
 let state='上行状态未知',condition='degraded',explanation='尚未取得可核验的主IPv4默认路由。';
 if(raw==='PREFERRED_MAIN_DEFAULT'){state=`默认IPv4：${dev}`;condition='degraded';explanation=`主路由表的优先默认路径指向 ${dev}；${carrier===1?'内核报告有载波':carrier===0?'内核报告无载波':'载波状态未知'}。这是主表快照，不是所有策略流量的实际选路证明。`;}
 if(raw==='NONE'){state='未发现IPv4默认路由';explanation='主路由表未发现启用的IPv4默认路由；策略路由、IPv6和互联网是否可用尚不能据此判定。';}
 if(raw==='AMBIGUOUS'){state='多个默认路径 · 待确认';explanation='存在同优先级的默认路由，不能猜测唯一出口。';}
 return {label:'上行连接',state,condition,explanation:explanation+' 不等于5G已注册或互联网可达。',raw};
}
export function uplinkDetailLines(value,wanLabel,wanState,box){
 const p=uplinkPresentation(value),lines=[p.explanation,`逻辑接口 ${wanLabel||'wan'}：${wanState||'UNKNOWN'}`];
 if(value?.routes?.length)for(const r of value.routes)lines.push(`主表默认路径 ${r.device}；网关 ${r.gateway??'直连/未提供'}；metric ${r.metric}`);
 for(const l of value?.usbLinks??[])lines.push(`${l.device} 内核载波：${l.carrier===1?'1（有载波）':l.carrier===0?'0（无载波）':'未知'}；operstate ${l.operstate??'未知'}`);
 if(value?.usbLinksComplete===false)lines.push('USB命名接口清单未完整取得，不能推测其余链路状态');
 lines.push('通信盒数据读取：'+(box??'未知'),'5G网络注册：UNKNOWN（现有来源未证明）','互联网可达性：由独立浏览器网站检测给出，不从USB或路由推断','范围：主IPv4路由表与内核netdev；未执行策略路由查找，IPv6未知');
 return lines.join('\n');
}
