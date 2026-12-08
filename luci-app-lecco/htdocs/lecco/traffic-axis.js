// Decimal bytes/s throughout. Independent display state per selected time window.
import {PLOT_BASE,PLOT_SPAN} from './traffic-chart.js';
export function niceCeiling(value){
 const v=Math.max(1,Number.isFinite(value)?value:1),power=10**Math.floor(Math.log10(v)),fraction=v/power;
 return (fraction<=1?1:fraction<=2?2:fraction<=5?5:10)*power;
}
export function axisRange(peak){const step=niceCeiling(Math.max(1,peak)/4);return{step,max:step*4};}
export function formatAxisRate(value){
 if(!Number.isFinite(value)||value<0)return'—';
 const index=value>=1e9?3:value>=1e6?2:value>=1e3?1:0,units=['B/s','kB/s','MB/s','GB/s'],n=value/(1000**index);
 return `${Number(n.toFixed(2))} ${units[index]}`;
}
export function createTrafficAxis({shrinkDelayMs=15000}={}){
 const windows=new Map();
 return{range(points,seconds,now){
  const start=now-seconds*1000,visible=points.filter(p=>p.at>=start&&p.at<=now),peak=Math.max(0,...visible.flatMap(p=>[p.up,p.down]));
  const desired=axisRange(peak);let state=windows.get(seconds);
  if(!state||desired.max>state.max){state={...desired,lowSince:null};windows.set(seconds,state);}
  else if(desired.max<=state.max/2){
   if(state.lowSince===null)state.lowSince=now;
   if(now-state.lowSince>=shrinkDelayMs){Object.assign(state,desired,{lowSince:null});}
  }else state.lowSince=null;
  return{max:state.max,step:state.step,peak,visible,ticks:Array.from({length:5},(_,i)=>{const value=(4-i)*state.step;return{value,label:formatAxisRate(value),y:PLOT_BASE-value/state.max*PLOT_SPAN};})};
 },reset(){windows.clear();}};
}
