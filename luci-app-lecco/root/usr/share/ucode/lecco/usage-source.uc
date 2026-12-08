'use strict';
import {parse_routes} from 'lecco.uplink';
import {counter} from 'lecco.usage-ledger';

export function uptime(fs) {
 let raw=fs.readfile('/proc/uptime',128),m=type(raw)=='string'?match(raw,/^([0-9]{1,10})[.]/):null;
 return m?int(m[1]):null;
};
export function uptime_ms(fs) {
 let raw=fs.readfile('/proc/uptime',128),m=type(raw)=='string'?match(raw,/^([0-9]{1,10})\.([0-9]{2}) /):null;
 if(!m)return null;
 let ms=int(m[1])*1000+int(m[2])*10;
 return ms<=1000000000000?ms:null;
};
function route(raw) {
 let r=parse_routes(raw);
 return r.state=='PREFERRED_MAIN_DEFAULT'?r.preferred:null;
};
function read(fs,path) {
 let raw=fs.readfile(path,64);
 return type(raw)=='string'?trim(raw):null;
};
function counters(fs,read_clock,max_read_time) {
 let mono=read_clock(fs),before=fs.readfile('/proc/net/route',32769),selected=route(before);
 if(!selected||mono==null)return null;
 let name=selected.device,base='/sys/class/net/'+name;
 // A directly device-backed interface is the one counted layer. For an
 // unproven stack (tunnel, bridge, PPP, VLAN), do not guess its lower device.
 if(!fs.stat(base+'/device')||read(fs,base+'/carrier')!='1')return null;
 let id=read(fs,base+'/ifindex'),link=read(fs,base+'/iflink');
 if(!id||!match(id,/^[1-9][0-9]{0,9}$/)||link!=id)return null;
 let rx=read(fs,base+'/statistics/rx_bytes'),tx=read(fs,base+'/statistics/tx_bytes');
 let next=fs.readfile('/proc/net/route',32769),end=read_clock(fs);
 let after=next==before?selected:route(next);
 if(!counter(rx)||!counter(tx)||!after||selected.device!=after.device||selected.gateway!=after.gateway||
    selected.metric!=after.metric||selected.flags!=after.flags||
    read(fs,base+'/ifindex')!=id||read(fs,base+'/carrier')!='1'||end==null||end<mono||end-mono>max_read_time)return null;
 return {device:name,identity:sprintf('%J',[selected,id]),ifindex:id,mono,readThroughMono:end,rx,tx};
}
export function observe(fs,clock) {
 let wall=clock();
 if(wall<1704067200||wall>=4102416000)return null;
 let sample=counters(fs,uptime,1);
 return sample?{...sample,wall}:null;
};
export function observe_precise(fs) {
 return counters(fs,uptime_ms,1000);
};
