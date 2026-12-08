'use strict';

const SCHEMA='LECCO-CELLULAR-BRIDGE-1', SOURCE='OFONO_SYSTEM_BUS', MAX_AGE=15000;
const STATES=['registered','roaming','unregistered','searching','denied','unknown'];
const REGISTERED=['registered','roaming'], RELATIVE_SOURCE='OFONO_NETWORK_REGISTRATION_STRENGTH';
const TECH=['NR','LTE','UMTS','GSM','UNKNOWN'];
const CELL_STATES=['NOT_AVAILABLE','TIMEOUT','SCHEMA','UNAVAILABLE'];
const CODES=['AUTH','BUSY','STALE','TIMEOUT','SCHEMA','UNAVAILABLE','SOURCE_CHANGED','TRANSPORT','INTERNAL','CONFIG'];
const ZONES=['soc-thmzone','nrcp-thmzone','pa5g-thmzone'];
const ZONE_ERRORS=['UNAVAILABLE','PERMISSION','SCHEMA','AMBIGUOUS','TIMEOUT'];
const THERMAL_AGE=45000;
function bounded(v,max){return type(v)=='int'&&v>=0&&v<=max;}
function failed(code){return {state:'error',code};}

function project_thermal(thermal, lag){
 if(thermal.source!='LINUX_THERMAL_SYSFS'||thermal.unit!='mC')return failed('SCHEMA');
 if(thermal.state=='STALE')return failed('STALE');
 if(!bounded(thermal.readAgeMs,THERMAL_AGE)||type(thermal.zones)!='object')return failed('SCHEMA');
 let age=thermal.readAgeMs+lag;
 if(age>THERMAL_AGE)return failed('STALE');
 let zones={};
 for(let name in ZONES){
  let zone=thermal.zones[name],state=zone?.state,raw=zone?.value;
  zones[name]=state=='CURRENT'&&type(raw)=='int'&&raw>=-40000&&raw<=150000?{state,value:raw}:
   {state:index(ZONE_ERRORS,state)>=0?state:'SCHEMA'};
 }
 return {state:'available',source:'LINUX_THERMAL_SYSFS',unit:'mC',ageMs:age,zones};
}

// Only the local backend supplies this envelope. The CGI never exposes
// location identifiers from the optional device-local source.
export function project_bridge(v, read_ms, private_view, after_ms){
 if(v?.schema!=SCHEMA)return failed('SCHEMA');
 if(v.error!=null)return failed(index(CODES,v.error.code)>=0?v.error.code:'UNAVAILABLE');
 after_ms=after_ms??0;
 if(v.source!=SOURCE||!bounded(v.readAgeMs,MAX_AGE)||!bounded(read_ms,1000)||!bounded(after_ms,4000)||
  type(v.data)!='object'||index(STATES,v.data.registration)<0||index(TECH,v.data.technology)<0)return failed('SCHEMA');
 let age=v.readAgeMs+read_ms+after_ms;
 if(age>MAX_AGE)return failed('STALE');
 let out={state:'available',source:SOURCE,ageMs:age,registration:v.data.registration,technology:v.data.technology};
 if(v.thermal!=null)out.thermal=project_thermal(v.thermal,read_ms+after_ms);
 let relative=v.data.relativeSignal;
 if(index(REGISTERED,out.registration)>=0&&relative?.source==RELATIVE_SOURCE&&
  relative.unit=='PERCENT'&&bounded(relative.value,100))
  out.relativeSignal={source:RELATIVE_SOURCE,unit:'PERCENT',value:relative.value};
 let cell=v.data.servingCell;
 if(v.data.cellState!='CURRENT'){
  out.cellState=index(CELL_STATES,v.data.cellState)>=0&&cell==null?v.data.cellState:'SCHEMA';
  return out;
 }
 let nci=cell?.nCellId;
 // The C Bridge publishes uint32. Retain compatibility with the local
 // Python prototype's decimal representation without expanding its width.
 if(type(nci)=='string'&&match(nci,/^[1-9][0-9]{0,9}$/))nci=int(nci);
 if(index(REGISTERED,out.registration)<0||out.technology!='NR'||cell?.technology!='NR'||
  !bounded(cell.nrArfcn,3279165)||!bounded(nci,4294967295)||nci==0||!bounded(cell.tac,16777215)){
  out.cellState='SCHEMA';
  return out;
 }
 out.cellState='CURRENT';
 out.servingCell={technology:'NR',nrArfcn:cell.nrArfcn};
 if(bounded(cell.pci,1007))out.servingCell.pci=cell.pci;
 let raw={};
 for(let field in ['ssRsrp','ssRsrq','ssSinr']){
  let value=cell.signalRaw?.[field];
  if(type(value)=='int'&&value>=-2147483648&&value<=2147483647)raw[field]=value;
 }
 if(length(keys(raw)))out.servingCell.signalRaw=raw;
 if(private_view)out.servingCell={...out.servingCell,nCellId:nci,tac:cell.tac};
 return out;
};
