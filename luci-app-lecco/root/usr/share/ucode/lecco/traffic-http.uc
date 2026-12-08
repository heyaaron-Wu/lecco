'use strict';
import {telemetry_request} from 'lecco.gateway';
import {create_control} from 'lecco.control';
import {project_telemetry} from 'lecco.telemetry';
import {create_traffic_reader,TRAFFIC_CODES,UPLINK_SOURCE} from 'lecco.traffic-reader';
import {uptime_ms} from 'lecco.usage-source';

export function serve_traffic(fs,env,profile){
 const kernel=profile=='uplink';
 function monotonic(){let ms=uptime_ms(fs);if(ms===null)die('STATE');return ms;}
 function send(status,p){if(p.delivery&&p.sample){let at=monotonic();p.delivery.cgiResponseReadyUptimeMs=at;p.sample.ageMs=at-p.sample.uptimeMs;p.sample.stale=p.sample.ageMs>2500;}print('Status: ',status,'\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\n\r\n',sprintf('%J',p),'\n');}
const schema='LECCO-TRAFFIC-1',began=monotonic();
const request=telemetry_request(env,kernel);if(!request){send('403 Forbidden',{schema,error:{code:'PERMISSION'}});exit(0);}
const control=create_control(fs);let p=null,result;
try{
 if(!control.enabled())die('DISABLED');
 let reader=create_traffic_reader(fs,monotonic,profile),packet=reader.get(request.afterSample);
 if(packet)packet=reader.wait_for_new(request.afterSample,packet,sleep,()=>control.enabled());
 if(!packet&&kernel)packet={error:{code:'BASELINE'}};
 if(!packet){p=fs.popen('/usr/bin/lua /usr/share/lecco/traffic-sampler.lua snapshot'+(request.afterSample==null?'':' '+sprintf('%.0f',request.afterSample)),'r');if(!p)die('UNAVAILABLE');let raw='';
 while(true){let part=p.read(4096);if(!part)break;raw+=part;if(length(raw)>65536)die('LIMIT');}
 let rc=p.close();p=null;if(rc!=0)die('UNAVAILABLE');packet=json(raw);}
 if(packet.error){
  if(index(TRAFFIC_CODES,packet.error.code)<0)die('SCHEMA');
  result={schema,error:{code:packet.error.code}};
 }
 else{
  let projected=project_telemetry('traffic',{traffic:packet.data}),s=packet.sample;
  if(type(s)!='object'||type(s.reused)!='bool'||type(s.stale)!='bool')die('STATE');
  for(let key in ['uptimeMs','startedUptimeMs','elapsedMs','sequence','streamStartedUptimeMs','cacheCommittedUptimeMs','ageMs'])if(type(s[key])!='int'||s[key]<0||s[key]>1000000000000)die('STATE');
  if(s.uptimeMs-s.startedUptimeMs!=s.elapsedMs||s.cacheCommittedUptimeMs<s.uptimeMs)die('STATE');
  let delivery=packet.delivery;if(type(delivery)!='object')die('STATE');for(let key in ['handlerStartedUptimeMs','returnedUptimeMs'])if(type(delivery[key])!='int'||delivery[key]<0||delivery[key]>1000000000000)die('STATE');
  let code=packet.producerError;if(code!=null&&index(TRAFFIC_CODES,code)<0)die('STATE');
  let history=packet.history; if(type(history)!='array'||length(history)>600)die('STATE');let prevSeq=-1,prevAt=-1;for(let row in history){if(type(row)!='array'||length(row)!=4)die('STATE');for(let value in row)if(type(value)!='int'||value<0||value>1000000000000)die('STATE');if(row[0]>s.sequence||row[0]<=prevSeq||row[1]<prevAt||row[1]>s.uptimeMs||s.uptimeMs-row[1]>300000)die('STATE');prevSeq=row[0];prevAt=row[1];}if(packet.historyLeaseMs!=600000)die('STATE');
  result={schema,source:kernel?UPLINK_SOURCE:'Mihomo /traffic',...(kernel?{device:packet.device}:{}),data:projected.data,sample:s,history,historyAfter:request.afterSample,historyLeaseMs:600000,producerError:code,delivery:{...delivery,cgiStartedUptimeMs:int(began)}};
 }
 if(!control.enabled())die('DISABLED');
}catch(e){result={schema,error:{code:index(['DISABLED','LIMIT','STATE','SCHEMA'],''+e)>=0?''+e:'UNAVAILABLE'}};}
if(p)p.close();send(result.error?'503 Service Unavailable':'200 OK',result);
};
