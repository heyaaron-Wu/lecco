'use strict';
import * as fs from 'fs';
import {connect} from 'ubus';
import {collect_devices} from 'lecco.precision-observe';
import {parse_routes} from 'lecco.uplink';
import {uptime_ms} from 'lecco.usage-source';

const LIMIT=128;
const INTERFACE_LIMIT=8, AP_LIMIT=12;
const interface_name=name=>type(name)=='string'&&match(name,/^[A-Za-z0-9][A-Za-z0-9_.-]{0,14}$/);
const network_names=value=>filter(type(value)=='array'?value:type(value)=='string'?split(value,/\s+/):[],
 name=>type(name)=='string'&&match(name,/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/));
const enabled=value=>value===true||value===1||value=='1';

export function lan_scope(interfaces,zones,pools,routes) {
 let allowed=['lan'],dhcp=[],denied=['wan','wan6'],blocked=['lo'],devs=[],networks=[];
 const rows=type(interfaces)=='array'?interfaces:[];
 for(let route in routes??[])if((route.flags&1)!=0)push(blocked,route.device);
 for(let _,zone in zones??{}){
  if(zone.name=='lan'&&!enabled(zone.masq)&&!enabled(zone.masq6))
   for(let name in network_names(zone.network))push(allowed,name);
  if(zone.name=='wan'||enabled(zone.masq)||enabled(zone.masq6)){
   for(let name in network_names(zone.network))push(denied,name);
   for(let name in network_names(zone.device))if(interface_name(name))push(blocked,name);
  }
 }
 for(let _,pool in pools??{})if(!enabled(pool.ignore)||pool.ra=='server'||pool.dhcpv6=='server')
  for(let name in network_names(pool.interface))push(dhcp,name);
 for(let row in rows){
  const def=type(row.route)=='array'&&length(filter(row.route,item=>
   item.mask===0&&index(['0.0.0.0','::'],item.target)>=0))>0;
  if(index(denied,row.interface)>=0||def){
   push(denied,row.interface);
   if(interface_name(row.l3_device))push(blocked,row.l3_device);
   if(interface_name(row.device))push(blocked,row.device);
  }
 }
 let limited=false;
 for(let row in rows){
  const name=row.interface,dev=row.l3_device;
  const local=index(allowed,name)>=0||row.proto=='static'&&index(dhcp,name)>=0;
  if(row.up!==true||!local||index(denied,name)>=0||!interface_name(dev)||index(blocked,dev)>=0)continue;
  if(index(devs,dev)<0){
   if(length(devs)>=INTERFACE_LIMIT){limited=true;continue;}
   push(devs,dev);
  }
  if(index(networks,name)<0)push(networks,name);
 }
 return {devices:devs,networks,blocked,denied,limited};
};

export function lan_access_points(objects,wireless,scope,bridge_port){
 let bindings={};
 for(let _,radio in wireless??{})if(type(radio.interfaces)=='array')
  for(let iface in radio.interfaces)if(interface_name(iface.ifname))
   bindings[iface.ifname]=iface.config?.mode=='ap'?network_names(iface.config.network):null;
 const configured=keys(bindings);
 let aps=[];
 for(let name in type(objects)=='array'?objects:[]){
  if(type(name)!='string'||index(name,'hostapd.')!=0)continue;
  const iface=substr(name,8),networks=bindings[iface]??[];
  if(!interface_name(iface)||index(scope.blocked,iface)>=0||
     (index(configured,iface)>=0&&bindings[iface]==null)||
     length(filter(networks,net=>index(scope.denied,net)>=0)))continue;
  if(length(networks)?length(filter(networks,net=>index(scope.networks,net)>=0)):
     length(filter(scope.devices,dev=>dev==iface||bridge_port(dev,iface))))push(aps,name);
 }
 return {aps:slice(aps,0,AP_LIMIT),limited:length(aps)>AP_LIMIT};
};

function pipe_read(command){
 const pipe=fs.popen(command,'r');if(!pipe)return null;
 let raw;try{raw=pipe.read(32769);}catch(e){}
 return pipe.close()==0&&type(raw)=='string'&&length(raw)<=32768?raw:null;
}
export function neighbours(lines,device,at){
 if(type(lines)!='string')return [];
 const devices=type(device)=='array'?device:[device];
 let rows=[];
 for(let line in split(lines,'\n')){
  const p=split(replace(trim(line),/\s+/g,' '),' '),i=index(p,'lladdr');
  if(i<0||p[1]!='dev'||index(devices,p[2])<0||length(rows)>=LIMIT)continue;
  const address=lc(p[0]),mac=lc(p[i+1]??''),state=p[length(p)-1];
  if(!match(mac,/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/)||mac=='00:00:00:00:00:00'||
    index(['REACHABLE','STALE','DELAY','PROBE'],state)<0)continue;
  const ipv6=index(address,':')>=0;
  if(ipv6&&(!match(address,/^[0-9a-f:]{2,39}$/)||index(address,'ff')==0))continue;
  push(rows,{ip:ipv6?null:address,ipv6:ipv6?address:null,mac,source:ipv6?'IPv6 邻居表':'IPv4 邻居表',
   observation:'NEIGHBOUR_RECORD',observedAt:at,activeAt:state=='REACHABLE'?at:null});
 }
 return rows;
};
export function lan_devices(){
 const now=time(),bus=connect(null,1),began=uptime_ms(fs);
 let scope={devices:[],networks:[],blocked:[],denied:[],limited:false},wifi=[],wireless=false,limited=false;
 if(bus){
  const room=()=>{const now=uptime_ms(fs);return began!=null&&now!=null&&now>=began&&now-began<2300;};
  const read=(object,method,args)=>{
   if(!room()){limited=true;return null;}
   try{return bus.call(object,method,args??{});}catch(e){return null;}
  };
  const ports=(dev,iface)=>!!fs.stat('/sys/class/net/'+dev+'/brif/'+iface);
  try{
   let interfaces=read('network.interface','dump')?.interface;
   if(type(interfaces)!='array'){
    const lan=read('network.interface.lan','status');
    interfaces=lan?[{...lan,interface:'lan'}]:[];
   }
   const zones=read('uci','get',{config:'firewall',type:'zone'})?.values;
   const pools=read('uci','get',{config:'dhcp',type:'dhcp'})?.values;
   const raw=fs.readfile('/proc/net/route',32769);
   scope=lan_scope(interfaces,zones,pools,parse_routes(raw).routes);
   const objects=length(scope.devices)&&room()?bus.list():null;
   const wirelessInfo=length(filter(objects??[],name=>type(name)=='string'&&index(name,'hostapd.')==0))?
    read('network.wireless','status'):null;
   const ap=lan_access_points(objects,wirelessInfo,scope,ports);
   limited=limited||scope.limited||ap.limited;
   for(let name in ap.aps){
     if(length(wifi)>=LIMIT||!room()){limited=true;break;}
     const clients=read(name,'get_clients')?.clients;
     if(type(clients)!='object')continue;
     wireless=true;
     for(let m in keys(clients)){
      const client=clients[m],mac=lc(m);
      if(mac!='00:00:00:00:00:00'&&match(mac,/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/)&&enabled(client?.assoc)&&enabled(client?.authorized)){
       if(length(wifi)>=LIMIT){limited=true;break;}
       push(wifi,{mac,source:'无线关联',observation:'ASSOCIATED',observedAt:now,activeAt:now});
      }
     }
   }
  }catch(e){limited=true;}
  bus.disconnect();
 }
 const ip=fs.stat('/sbin/ip')?.type=='file'?'/sbin/ip':fs.stat('/usr/sbin/ip')?.type=='file'?'/usr/sbin/ip':null;
 let v4=null,v6=null;
 if(ip&&length(scope.devices)){
  v4=pipe_read(ip+' -4 neigh show 2>/dev/null');
  v6=pipe_read(ip+' -6 neigh show 2>/dev/null');
 }
 const base=collect_devices(fs,now,scope.devices);
 let rows=[...map(base.rows,row=>({...row,observedAt:now})),...wifi,...neighbours(v4,scope.devices,now),...neighbours(v6,scope.devices,now)];
 return {...base,state:length(rows)?'CURRENT':base.state,rows:slice(rows,0,LIMIT*2),observedAt:now,
  sources:{...base.sources,neighboursV4:v4!=null,neighboursV6:v6!=null,wireless},limited:limited||base.limited||length(rows)>LIMIT*2};
};
