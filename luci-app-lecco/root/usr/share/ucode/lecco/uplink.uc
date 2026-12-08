'use strict';
const SCHEMA='LECCO-UPLINK-1';
function valid_interface(v){return type(v)=='string'&&length(v)>0&&length(v)<=15&&v!='.'&&v!='..'&&match(v,/^[A-Za-z0-9_.:-]+$/);}
function unknown(code){return {state:'UNKNOWN',code,routes:[],preferred:null};}
function hexnum(v){let n=0;for(let c in split(lc(v),'')){let d=index('0123456789abcdef',c);if(d<0)die('ROUTE_SCHEMA');n=n*16+d;}return n;}
function ipv4(v){let a=[];for(let i=6;i>=0;i-=2)push(a,hexnum(substr(v,i,2)));return join('.',a);}
export function parse_routes(raw){
 if(type(raw)!='string'||length(raw)>32768)return unknown('ROUTE_READ_UNAVAILABLE');
 let lines=split(trim(raw),'\n');if(length(lines)<1||length(lines)>257||!match(lines[0],/^Iface\s+Destination\s+Gateway\s+Flags\s+/))return unknown('ROUTE_SCHEMA');
 let routes=[],ids={};
 for(let i=1;i<length(lines);i++){
  if(trim(lines[i])=='')continue;let a=split(replace(trim(lines[i]),/\s+/g,' '),' ');
  if(length(a)<11||!valid_interface(a[0])||!match(a[1],/^[0-9A-Fa-f]{8}$/)||!match(a[2],/^[0-9A-Fa-f]{8}$/)||!match(a[3],/^[0-9A-Fa-f]{1,8}$/)||!match(a[6],/^[0-9]{1,10}$/)||+a[6]>2147483647||!match(a[7],/^[0-9A-Fa-f]{8}$/))return unknown('ROUTE_SCHEMA');
  if(a[1]!='00000000'||a[7]!='00000000')continue;
  let r={device:a[0],gateway:a[2]=='00000000'?null:ipv4(a[2]),metric:+a[6],flags:hexnum(a[3])},id=sprintf('%J',r);
  if(!ids[id]){ids[id]=true;push(routes,r);}if(length(routes)>8)return unknown('ROUTE_LIMIT');
 }
 for(let r in routes)if((r.flags&~515)!=0)return unknown('UNSUPPORTED_ROUTE_FLAGS');
 let active=filter(routes,r=>(r.flags&1)!=0);
 if(!length(active))return {state:'NONE',code:'NO_UP_MAIN_DEFAULT',routes,preferred:null};
 let minimum=2147483647;for(let r in active)if(r.metric<minimum)minimum=r.metric;
 let best=filter(active,r=>r.metric==minimum);
 if(length(best)!=1)return {state:'AMBIGUOUS',code:'EQUAL_METRIC_DEFAULTS',routes,preferred:null};
 if((best[0].flags&512)!=0)return {state:'UNKNOWN',code:'REJECT_MAIN_DEFAULT',routes,preferred:null};
 return {state:'PREFERRED_MAIN_DEFAULT',code:null,routes,preferred:best[0]};
};
function read_bound(fs,path,max){let f=fs.open(path,'r');if(!f)return null;let v;try{v=f.read(max+1);}catch(e){f.close();return null;}f.close();return type(v)=='string'&&length(v)<=max?v:null;}
function link(fs,name){let raw=read_bound(fs,'/sys/class/net/'+name+'/carrier',8),op=read_bound(fs,'/sys/class/net/'+name+'/operstate',32),carrier=raw!=null&&match(trim(raw),/^[01]$/)?+trim(raw):null;op=op!=null?trim(op):null;if(index(['unknown','notpresent','down','lowerlayerdown','testing','dormant','up'],op)<0)op=null;return {device:name,carrier,operstate:op};}
export function collect_uplink(fs,clock){
 let began=clock(),route=parse_routes(read_bound(fs,'/proc/net/route',32768)),usb=[],usbComplete=true;
 try{let names=fs.lsdir('/sys/class/net');if(type(names)!='array')usbComplete=false;else for(let name in names)if(match(name,/^usb[0-9]{1,3}$/)){if(length(usb)>=8){usbComplete=false;break;}push(usb,link(fs,name));}}catch(e){usbComplete=false;}
 let selected=null;if(route.preferred){for(let row in usb)if(row.device==route.preferred.device)selected=row;if(!selected)selected=link(fs,route.preferred.device);}let ended=clock();
 if(type(began)!='int'||type(ended)!='int'||began<0||ended<began||ended>1000000000000)return {schema:SCHEMA,source:'OpenWrt kernel read-only',scope:'MAIN_IPV4_DEFAULT_NOT_POLICY_LOOKUP',freshness:'UNKNOWN',state:'UNKNOWN',code:'CLOCK',routes:[],preferred:null,selectedLink:null,usbLinks:[],usbLinksComplete:false,startedUptimeMs:null,uptimeMs:null};
 if(ended-began>1000)return {schema:SCHEMA,source:'OpenWrt kernel read-only',scope:'MAIN_IPV4_DEFAULT_NOT_POLICY_LOOKUP',freshness:'UNKNOWN',...unknown('SAMPLE_WINDOW_EXCEEDED'),selectedLink:null,usbLinks:[],usbLinksComplete:false,startedUptimeMs:began,uptimeMs:ended};
 return {schema:SCHEMA,source:'OpenWrt kernel read-only',scope:'MAIN_IPV4_DEFAULT_NOT_POLICY_LOOKUP',freshness:route.state=='UNKNOWN'?'UNKNOWN':'CURRENT',...route,selectedLink:selected,usbLinks:usb,usbLinksComplete:usbComplete,startedUptimeMs:began,uptimeMs:ended};
};
