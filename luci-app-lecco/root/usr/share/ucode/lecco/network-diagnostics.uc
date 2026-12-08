'use strict';
import * as fs from 'fs';
import {uptime} from 'lecco.usage-source';
import {collect_uplink} from 'lecco.uplink';
import {get_lock,read_json,write_runtime,RUN} from 'lecco.precision-store';
import {quality_settings,public_ip} from 'lecco.precision-quality';
import {ipv4} from 'lecco.precision-observe';

const CHECKS=['route','usb','cellular','bridge','vendor','proxy','dns','ping','trace'];
const ACTIVE=['dns','ping','trace'];
const LABELS={route:'默认路由',usb:'USB 链路',cellular:'蜂窝状态',bridge:'Cellular Bridge',
 vendor:'原厂 HTTP',proxy:'OpenClash / Mihomo',dns:'DNS 解析',ping:'网关 Ping',trace:'路由追踪'};

function result(id,state,detail,at,output){
 return {id,label:LABELS[id],state,detail,observedAt:at,output:output??null};
}
function read(name,mono,maxAge){
 let raw;
 try{raw=read_json(RUN,name,8192);}catch(e){return {state:'READ_ERROR'};}
 if(!raw||type(raw.mono)!='int'||raw.mono>mono)return {state:'UNKNOWN'};
 return {state:mono-raw.mono>maxAge?'STALE':'CURRENT',raw};
}
function observation(id,packet,value,wall){
 if(packet.state!='CURRENT')return result(id,packet.state,'既有采集记录',packet.raw?.at??null);
 if(value=='CURRENT'||value=='available')return result(id,'OK','最近一次有效读取',packet.raw.at);
 if(value=='DISCONNECTED'||value=='disconnected')return result(id,'FAULT','设备明确报告断开',packet.raw.at);
 if(value=='UNAVAILABLE'||value=='error')return result(id,'READ_ERROR','读取失败，连接状态未确认',packet.raw.at);
 return result(id,'UNKNOWN','无独立来源状态',packet.raw.at??wall);
}
function state_check(id,mono,wall) {
 if(id=='proxy'){
  const proxy=read('mihomo-observation.json',mono,90);
  return observation(id,proxy,proxy.raw?.state,wall);
 }
 if(index(['vendor','bridge','cellular'],id)>=0){
  const cell=read('radio-observation.json',mono,45),raw=cell.raw;
  if(id=='vendor')return observation(id,cell,raw?.sources?.vendor??raw?.vendorState,wall);
  if(id=='bridge')return observation(id,cell,raw?.sources?.bridge??raw?.bridgeState,wall);
  return observation(id,cell,raw?.state,wall);
 }
 const uplink=collect_uplink(fs,()=>int((uptime(fs)??0)*1000));
 if(id=='route'){
  if(uplink.state=='PREFERRED_MAIN_DEFAULT'){
   const route=uplink.preferred;
   return result(id,'OK',route.device+(route.gateway?' · '+route.gateway:''),wall);
  }
  return result(id,uplink.state=='NONE'?'FAULT':'UNKNOWN',
   uplink.state=='NONE'?'主 IPv4 路由表没有可用默认路由':'无法确定唯一默认出口',wall);
 }
 const links=uplink.usbLinks;
 if(!uplink.usbLinksComplete)return result(id,'READ_ERROR','USB 链路读取不完整',wall);
 if(!length(links))return result(id,'UNKNOWN','未找到已识别的 USB 网络接口',wall);
 return result(id,length(filter(links,v=>v.carrier==1))?'OK':length(filter(links,v=>v.carrier==0))==length(links)?'FAULT':'UNKNOWN',
  join(' · ',map(links,v=>v.device+' '+(v.carrier==1?'有载波':v.carrier==0?'无载波':'载波未知'))),wall);
}
function executable(name){
 for(let dir in ['/bin','/usr/bin','/sbin','/usr/sbin']){
  const path=dir+'/'+name;
  if(fs.stat(path)?.type=='file')return path;
 }
 return null;
}
export function parse_diagnostic(id,status,output,wall,target){
 if(status==124||status==137||status==143)return result(id,'TIMEOUT','探测未在时限内返回',wall,output);
 if(id=='dns'){
  const answer=match(output,/(^|\n)Name:[ \t]*openwrt\.org\.?[ \t]*\n[ \t]*Address([ \t]+[0-9]+)?:[ \t]+[0-9a-fA-F:.]+/i);
  return result(id,status==0&&answer?'OK':status==0?'UNKNOWN':'PROBE_FAILED','路由器 DNS · openwrt.org',wall,output);
 }
 if(id=='ping'){
  const matchCounts=match(output,/([0-9]+) packets transmitted, ([0-9]+) (packets )?received/);
  return result(id,matchCounts?(+matchCounts[2]>0?'OK':'PROBE_FAILED'):'READ_ERROR','默认网关 · '+target,wall,output);
 }
 const reached=length(filter(split(output,'\n'),line=>{
  const row=match(trim(line),/^[0-9]+\s+([0-9.]+)\s/);
  return row&&row[1]==target;
 }));
 return result(id,reached?'OK':status==0?'UNKNOWN':'PROBE_FAILED','最多 5 跳 · '+target,wall,output);
};
function probe(id,wall){
 const timeout=executable('timeout'),tool=executable({dns:'nslookup',ping:'ping',trace:'traceroute'}[id]);
 if(!timeout||!tool)return result(id,'UNAVAILABLE','路由器未提供所需探测命令',wall);
 let target;
 if(id!='dns'){
  const route=collect_uplink(fs,()=>int((uptime(fs)??0)*1000));
  target=route.preferred?.gateway;
  if(id=='trace'){
   let preferred;try{preferred=quality_settings();}catch(e){}
   if(preferred?.path=='internet'&&public_ip(preferred.target))target=preferred.target;
  }
  if(!ipv4(target))return result(id,'UNKNOWN','没有可核实的探测目标',wall);
 }
 const args=id=='dns'?'openwrt.org':id=='ping'?'-c 2 -W 1 -w 3 '+target:'-n -m 5 -q 1 -w 1 '+target;
 const pipe=fs.popen(timeout+' '+(id=='trace'?'7':'4')+' '+tool+' '+args+' 2>&1','r');
 if(!pipe)return result(id,'READ_ERROR','无法启动探测',wall);
 let raw;try{raw=pipe.read(8193);}catch(e){}
 const status=pipe.close();
 if(type(raw)!='string'||length(raw)>8192)return result(id,'READ_ERROR','探测输出不可用',wall);
 return parse_diagnostic(id,status,trim(replace(raw,/[\x00-\x08\x0b-\x1f\x7f]/g,'')),wall,target);
}
export function diagnose(args) {
 if(type(args)!='object'||length(keys(args))!=1||index(CHECKS,args.id)<0)die('SCHEMA');
 const id=args.id,mono=uptime(fs),wall=time();
 if(mono==null)die('UNAVAILABLE');
 if(index(ACTIVE,id)<0)return state_check(id,mono,wall);
 const lock=get_lock(RUN,'network-diagnostics.lock');
 if(!lock)die('BUSY');
 let response;
 try{
  const last=read_json(RUN,'network-diagnostics.json',2048)??{};
  if(type(last[id])=='int'&&mono>=last[id]&&mono-last[id]<10)die('BUSY');
  last[id]=mono;
  write_runtime('network-diagnostics.json',last);
  response=probe(id,wall);
 }catch(e){lock.close();die(''+e);}
 lock.close();
 return response;
};
