// Explicit, bounded projection. No raw upstream response is logged or persisted.
'use strict';
import {project_bridge} from 'lecco.cellular-bridge';
const SCHEMA='LECCO-CELLULAR-1',SOURCE='Communication shell fixed GET';
const CODES=['AUTH','TIMEOUT','LIMIT','SCHEMA','PERMISSION','CONFIG','TRANSPORT','UPSTREAM','UNAVAILABLE','STATE','BUSY'];
function fail(code){return {schema:SCHEMA,error:{code}};}
function obj(v){return type(v)=='object';}
function text(v){return type(v)=='string'&&length(v)>0&&length(v)<=64&&!match(v,/[[:cntrl:]]/);}
function number(v){return (type(v)=='int'||type(v)=='double')&&v==v&&v>=-9007199254740991&&v<=9007199254740991;}
function raw(v){return v===null||number(v)||text(v);}
function need(v){if(!v)die('SCHEMA');}
export function private_host(v){
 if(!text(v))return false;let parts=split(v,'.');if(length(parts)!=4)return false;
 for(let p in parts)if(!match(p,/^(0|[1-9][0-9]{0,2})$/)||int(p)>255)return false;
 let a=int(parts[0]),b=int(parts[1]);return a==10||(a==192&&b==168)||(a==172&&b>=16&&b<=31);
};
function endpoint_error(v){return obj(v?.error)?{state:'error',code:index(CODES,v.error.code)>=0?v.error.code:'UNAVAILABLE'}:null;}
function decode_endpoint(v){if(type(v)!='string')return v;try{need(length(v)<=131072);return json(v);}catch(e){return {error:{code:'SCHEMA'}};}}
function source_sample(v){
 need(obj(v));for(let key in ['startedUptimeMs','uptimeMs','elapsedMs'])need(number(v[key])&&v[key]>=0&&v[key]<=1000000000000&&v[key]==int(v[key]));
 need(v.uptimeMs-v.startedUptimeMs==v.elapsedMs);return {startedUptimeMs:v.startedUptimeMs,uptimeMs:v.uptimeMs,elapsedMs:v.elapsedMs};
}
function rat_code(raw){
 let value=lc(replace(trim(raw),/[ \t]+/g,''));
 return {nr:'nr','5g':'nr','5gnr':'nr',lte:'lte','4g':'lte','4glte':'lte',ltea:'lte-a','lte-a':'lte-a','4glte-a':'lte-a',umts:'wcdma',wcdma:'wcdma',gsm:'gsm'}[value]??value;
}
function record(v,i){
 need(obj(v));let labels=[],fields=[];
 for(let key in ['Technology','technology','RAT','rat','NetworkType'])if(v[key]!==null){need(text(v[key]));push(labels,v[key]);push(fields,key);}
 let attribution='UNKNOWN',canonical=null;
 for(let t in labels){let c=rat_code(t);if(canonical!==null&&c!=canonical)attribution='CONFLICT';else if(attribution!='CONFLICT')attribution='EXPLICIT';canonical=c;}
 let out={index:i,technologyRaw:length(labels)?join(' / ',labels):null,technologyField:length(fields)?join(' / ',fields):null,attribution};
 need(out.technologyRaw===null||text(out.technologyRaw));need(out.technologyField===null||text(out.technologyField));
 for(let key,src in {bandRaw:'Band',arfcnRaw:'ARFCN',pciRaw:'PCI',rsrpRaw:'RSRP',rsrqRaw:'RSRQ',sinrRaw:'SINR'}){need(raw(v[src]));out[key]=v[src]??null;}
 return out;
}
function project_network(v){
 let e=endpoint_error(v);if(e)return e;
 try{need(obj(v));let d=v.Data??v;need(obj(d));let top=d.Technology??null,arr=d.Network;need((top===null||text(top))&&type(arr)=='array'&&length(arr)<=16);let records=[];
 for(let i=0;i<length(arr);i++)push(records,record(arr[i],i+1));
 // The observed 8080 contract has no confirmed registration field. A
 // successful HTTP request or an empty record list cannot decide attachment.
 return {state:'available',technologyRaw:top,records,registration:'UNKNOWN'};}
 catch(e){return {state:'error',code:'SCHEMA'};}
}
function project_shell(v){
 let e=endpoint_error(v);if(e)return e;
 try{need(obj(v?.sys));let s=v.sys;need(text(s.ver)&&number(s.uptime)&&s.uptime>=0&&s.uptime==int(s.uptime));let out={state:'available',version:s.ver,uptimeSeconds:s.uptime};
 if(s.total_memory!=null||s.free_memory!=null){let good=number(s.total_memory)&&number(s.free_memory)&&s.total_memory>=0&&s.free_memory>=0&&s.total_memory==int(s.total_memory)&&s.free_memory==int(s.free_memory)&&s.free_memory<=s.total_memory;out.memoryRaw=good?{total:s.total_memory,free:s.free_memory,unit:'UNVERIFIED'}:null;}return out;}
 catch(e){return {state:'error',code:'SCHEMA'};}
}
function project_thermal(v){
 if(!obj(v?.temp)||v.error!=null)return null;
 let zones={};
 for(let key in ['soc-thmzone','nrcp-thmzone','pa5g-thmzone']){
  let raw=v.temp[key];
  if(type(raw)=='int'&&raw>=-40000&&raw<=150000)zones[key]=raw;
 }
 return length(keys(zones))?zones:null;
}
export function project_cellular(r,host){
 if(!private_host(host)||!obj(r))return fail('SCHEMA');if(r.error)return fail(index(CODES,r.error.code)>=0?r.error.code:'UNAVAILABLE');
 let result={schema:SCHEMA,source:SOURCE,managementUrl:'http://'+host+':9527/',data:{network:project_network(decode_endpoint(r.network)),shell:project_shell(decode_endpoint(r.shell)),units:{rsrp:'VENDOR_UI_DBM_UNCALIBRATED',rsrq:'UNVERIFIED',sinr:'UNVERIFIED'}}};
 if(r.sample!=null)try{let s=source_sample(r.sample),n=source_sample(r.sample.network),h=source_sample(r.sample.shell);need(n.startedUptimeMs>=s.startedUptimeMs&&h.startedUptimeMs>=n.uptimeMs&&h.uptimeMs<=s.uptimeMs);result.sample={...s,network:n,shell:h};}catch(e){return fail('SCHEMA');}
 if(r.thermal!=null&&result.data.shell.state=='available'&&trim(result.data.shell.version)=='2024-10-24 12:09 [sms only]'){
  let thermal=decode_endpoint(r.thermal),e=endpoint_error(thermal),zones=project_thermal(thermal);
  if(r.sample?.thermal!=null)try{
   let t=source_sample(r.sample.thermal);
   need(t.startedUptimeMs>=result.sample.shell.uptimeMs&&t.uptimeMs<=result.sample.uptimeMs);
   result.sample.thermal=t;
  }catch(e){zones=null;}
  if(zones)result.data.shell.thermalZonesMilliC=zones;
  else result.data.shell.thermalCode=e?.code??'SCHEMA';
 }
 if(r.bridge!=null){
  let after=0,valid=true;
  if(r.sample?.bridge!=null)try{
   let b=source_sample(r.sample.bridge);
   need(b.startedUptimeMs>=result.sample.startedUptimeMs&&b.uptimeMs<=result.sample.network.startedUptimeMs);
   result.sample.bridge=b;after=result.sample.uptimeMs-b.uptimeMs;
  }catch(e){valid=false;}
  result.data.bridge=valid?project_bridge(decode_endpoint(r.bridge),r.bridge_read_ms,false,after):{state:'error',code:'SCHEMA'};
 }
 return result;
};
// lstat + descriptor identity + readback; trusted administrator boundary, not atomic hostile-root protection.
export function loadconfig(fs){
 let path='/etc/lecco/cellular.json',d=fs.lstat('/etc/lecco'),before=fs.lstat(path),fh=null;
 if(d?.type!='directory'||d.uid!=0||d.gid!=0||(d.mode&0o7777)!=0o700||before?.type!='file'||before.uid!=0||before.gid!=0||before.nlink!=1||(before.mode&0o7777)!=0o600||before.size<2||before.size>2048)return null;
 try{fh=fs.open(path,'re');if(!fh)die('CONFIG');let held=fs.stat('/proc/self/fd/'+fh.fileno());
 if(held?.type!='file'||held.inode!=before.inode||held.dev?.major!=before.dev?.major||held.dev?.minor!=before.dev?.minor||held.uid!=0||held.nlink!=1||(held.mode&0o7777)!=0o600)die('CONFIG');
 let raw=fh.read(2049),after=fs.lstat(path);fh.close();fh=null;
 if(type(raw)!='string'||length(raw)!=before.size||after?.inode!=before.inode||after.size!=before.size||after.mtime!=before.mtime||after.ctime!=before.ctime||after.uid!=0||(after.mode&0o7777)!=0o600)die('CONFIG');
 let c=json(raw);if(!obj(c)||length(keys(c))!=2||c.schema!='LECCO-CELLULAR-SOURCE-1'||!private_host(c.host))return null;return c;
 }catch(e){if(fh)fh.close();return null;}
};
export function main(fs,run){let c=loadconfig(fs);if(!c)return fail('UNCONFIGURED');let r;try{r=run(c.host);}catch(e){return fail('UNAVAILABLE');}return project_cellular(r,c.host);};
