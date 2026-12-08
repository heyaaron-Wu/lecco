import {radioTechnology} from './cellular-display.js';

// Four-bar signal indicator model. It only produces a strength level when the
// source explicitly supplies a verified dBm RSRP value and an attributed RAT.
// Raw vendor values and unverified units remain UNKNOWN; no SA/NSA or band
// inference is performed here.
export const SIGNAL_BARS_CONTRACT='LECCO-SIGNAL-BARS-1';
// These tags are issued by the Lecco projection, never copied from vendor text.
const VENDOR_RSRP_UNIT='VENDOR_UI_DBM_UNCALIBRATED';
const VERIFIED_RSRP_UNIT='VERIFIED_RSRP_DBM';

export function supportedRsrpSourceUnit(unit){
 return unit===VENDOR_RSRP_UNIT||unit===VERIFIED_RSRP_UNIT;
}

function number(value){
 const n=typeof value==='number'?value:(typeof value==='string'&&/^[+-]?\d+(?:\.\d+)?$/.test(value.trim())?Number(value):NaN);
 return Number.isFinite(n)?n:null;
}

// These are deliberately display bands, not a modem rating or a network
// quality score. They are used only after the data contract says RSRP is dBm.
const levelThresholds={LTE:[-115,-105,-95],NR:[-110,-100,-90]};
const hysteresisDb=2;
export function rsrpLevel(value,technology='NR',previous=null){
 const n=number(value);
 if(n===null)return 0;
 const thresholds=levelThresholds[technology]??levelThresholds.NR;
 if(!Number.isInteger(previous)||previous<1||previous>4)return 1+thresholds.filter(threshold=>n>=threshold).length;
 let level=previous;
 while(level<4&&n>=thresholds[level-1]+hysteresisDb)level++;
 while(level>1&&n<thresholds[level-2]-hysteresisDb)level--;
 return level;
}

function verifiedDisplay(result,level){
 const labels=['未知','弱信号','一般','良好','较强'];
 return {...result,level,state:level===1?'weak':'available',label:labels[level],
  ariaLabel:`${result.technology} 信号${level===1?'弱':labels[level]}，RSRP ${result.value} dBm`};
}

export function signalBarsState({rsrpRaw=null,unit=null,technology=null,stale=false,disconnected=false,missing=null,previous=null}={}){
 const result={contract:SIGNAL_BARS_CONTRACT,source:'UNKNOWN',level:0,raw:rsrpRaw,unit,technology,verified:false};
 if(stale)return{...result,state:'stale',label:'数据过期',ariaLabel:'蜂窝信号数据已过期'};
 if(disconnected)return{...result,state:'disconnected',label:'已断开',ariaLabel:'蜂窝网络已断开'};
 const value=number(rsrpRaw),radio=radioTechnology(technology),technologyValue=radio?.thresholdFamily;
 const reason=missing??(unit!==VERIFIED_RSRP_UNIT?'RSRP 单位未验证':
  !technologyValue?(radio?'当前制式暂无已验证分级':'无线记录制式未知'):value===null||value< -156||value> -31?'RSRP 未取得有效值':null);
 if(reason)return{...result,state:'unknown',label:'强度未知',ariaLabel:'蜂窝信号强度未知，'+reason};
 const level=rsrpLevel(value,technologyValue,previous?.technology===technologyValue?previous.level:null);
 return verifiedDisplay({...result,source:'VERIFIED',value,unit:'dBm',technology:technologyValue,verified:true},level);
}

export function createSignalBarStabilizer(){
 let identity=null,stamp=null,committed=null,pending=null;
 return (input,{sourceKey,sampledAt,reused=false}={})=>{
  const current=signalBarsState(input);
  if(!current.verified||!sourceKey||!Number.isSafeInteger(sampledAt)||sampledAt<0){
   identity=null;stamp=null;committed=null;pending=null;
   return current.verified?signalBarsState({missing:'采样时间或主服务小区身份未确认'}):current;
  }
  if(identity!==sourceKey){
   identity=sourceKey;stamp=sampledAt;committed=current;pending=null;
   return current;
  }
  if(sampledAt<stamp){
   identity=null;stamp=null;committed=null;pending=null;
   return signalBarsState({missing:'采样时间回退，等待新样本'});
  }
  if(sampledAt===stamp)return committed;
  stamp=sampledAt;
  if(reused){pending=null;committed=verifiedDisplay(current,committed.level);return committed;}
  const candidate=rsrpLevel(current.value,current.technology,committed.level);
  let level=committed.level;
  if(candidate===level)pending=null;
  else if(candidate===pending){level=candidate;pending=null;}
  else pending=candidate;
  // Keep the latest measurement intact. Only the visible level is stabilized.
  committed=verifiedDisplay(current,level);
  return committed;
 };
}

// Optional DOM adapter for the shared component layer. It has no network or
// timer side effects and leaves styling to the existing local CSS system.
export function createSignalBarsElement(document,model){
 if(!document?.createElementNS)throw new TypeError('document required');
 const value=model&&typeof model==='object'?model:signalBarsState();
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 // The painted bars extend from y=5 to y=17. Keep their center at the center of the viewport.
 svg.setAttribute('viewBox','0 1 24 20');svg.setAttribute('role','img');svg.classList.add('signal-bars');
 for(let i=0;i<4;i++){
  const rect=document.createElementNS('http://www.w3.org/2000/svg','rect');
  rect.setAttribute('x',String(2+i*5.5));rect.setAttribute('y',String(17-(i+1)*3));rect.setAttribute('width','3.5');rect.setAttribute('height',String((i+1)*3));rect.setAttribute('rx','1');rect.setAttribute('data-bar',String(i+1));svg.append(rect);
 }
 for(const [kind,shape] of [
  ['stale','M13 14a5 5 0 0 1 10 0a5 5 0 0 1-10 0M18 11l0 3 2 1'],
  ['disconnected','M3 3l18 15']
 ]){
  const marker=document.createElementNS('http://www.w3.org/2000/svg','path');
  marker.setAttribute('data-signal-marker',kind);
  marker.setAttribute('d',shape);
  svg.append(marker);
 }
 updateSignalBarsElement(svg,value);
 return svg;
}
export function updateSignalBarsElement(svg,value){
 svg.setAttribute('aria-label',value.ariaLabel);svg.dataset.signalState=value.state;svg.dataset.signalLevel=String(value.level);svg.dataset.signalSource=value.source;
 for(const bar of svg.querySelectorAll('[data-bar]'))bar.dataset.active=String(Number(bar.dataset.bar)<=value.level);
}
