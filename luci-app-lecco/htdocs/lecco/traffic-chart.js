// Presentation-only interpolation. Points keep their original receipt timestamps
// and values; no resampling, new values or network access occurs here.
import {formatRate} from './telemetry-view.js';
// The SVG viewBox is 1000×174. Keep the drawable plot bounds in one place so
// paths, cursor geometry, dots, and the external axis cannot drift apart.
export const CHART_WIDTH=1000;
export const CHART_HEIGHT=174;
export const PLOT_TOP=10;
export const PLOT_BASE=160;
export const PLOT_SPAN=PLOT_BASE-PLOT_TOP;
const WIDTH=CHART_WIDTH,BASE=PLOT_BASE,SPAN=PLOT_SPAN,GAP=2500;
export function segments(points,gapMs=GAP){
 const groups=[];for(const point of points){const last=groups.at(-1);if(!last||point.at-last.at(-1).at>gapMs||point.at<=last.at(-1).at)groups.push([point]);else last.push(point);}return groups;
}
const finiteNumber=v=>Number.isFinite(v)?v:0;
function tangent(prev,current,next){
 const h0=current.at-prev.at,h1=next.at-current.at,d0=(current.value-prev.value)/h0,d1=(next.value-current.value)/h1;
 if(!(h0>0&&h1>0)||d0*d1<=0)return 0;
 const w0=2*h1+h0,w1=h1+2*h0;
 return (w0+w1)/(w0/d0+w1/d1);
}
function endpointTangent(first,second,third,atEnd=false){
 const h0=second.at-first.at;
 if(!third)return finiteNumber((second.value-first.value)/h0);
 const h1=third.at-second.at,d0=(second.value-first.value)/h0,d1=(third.value-second.value)/h1;
 let m=atEnd?((2*h1+h0)*d1-h1*d0)/(h1+h0):((2*h0+h1)*d0-h0*d1)/(h0+h1);
 const edge=atEnd?d1:d0;
 if(m*edge<=0)m=0;else if(d0*d1<0&&Math.abs(m)>Math.abs(3*edge))m=3*edge;
 return finiteNumber(m);
}
function groupSlopes(values){
 return values.length===2?(()=>{const d=(values[1].value-values[0].value)/(values[1].at-values[0].at);return[d,d];})():values.map((point,i)=>i===0?endpointTangent(values[0],values[1],values[2]):i===values.length-1?endpointTangent(values[i-2],values[i-1],values[i],true):tangent(values[i-1],point,values[i+1]));
}
function curveGroup(group,key,start,end,peak){
 const x=p=>Math.max(0,Math.min(WIDTH,(p.at-start)/(end-start)*WIDTH));
 const y=p=>BASE-(p[key]/peak)*SPAN;
 if(group.length<2)return `M ${x(group[0])} ${y(group[0])}`;
 const values=group.map(point=>({at:point.at,value:point[key]}));
 const slopes=groupSlopes(values);
 let path=`M ${x(group[0])} ${y(group[0])}`;
 for(let i=0;i<group.length-1;i++){
  const h=values[i+1].at-values[i].at,dx=(x(group[i+1])-x(group[i]))/3;
  path+=` C ${x(group[i])+dx} ${y(group[i])-slopes[i]*h/(3*peak)*SPAN} ${x(group[i+1])-dx} ${y(group[i+1])+slopes[i+1]*h/(3*peak)*SPAN} ${x(group[i+1])} ${y(group[i+1])}`;
 }
 return path;
}
// Presentation-only cubic Hermite geometry. It passes through real samples and
// uses monotone tangents, so it cannot invent peaks or overshoot between them.
export function curvePath(points,key,start,end,peak,gapMs=GAP){
 if(!points.length||end<=start||peak<=0)return'';
 return segments(points,gapMs).map(group=>curveGroup(group,key,start,end,peak)).join(' ');
}
export function evaluateCurve(points,key,time,start,end,peak,gapMs=GAP){
 if(!points.length||end<=start||peak<=0)return null;
 const group=segments(points,gapMs).find(items=>time>=items[0].at&&time<=items.at(-1).at);
 if(!group)return null;
 const i=Math.max(0,group.findIndex(point=>point.at>=time)-1),left=group[i],right=group[Math.min(i+1,group.length-1)];
 if(left===right)return left[key];
 const values=group.map(point=>({at:point.at,value:point[key]})),slopes=groupSlopes(values),h=right.at-left.at,t=(time-left.at)/h,s=1-t;
 return s**3*left[key]+3*s*s*t*(left[key]+slopes[i]*h/3)+3*s*t*t*(right[key]-slopes[i+1]*h/3)+t**3*right[key];
}
export function areaPath(points,key,start,end,peak){
 if(end<=start||peak<=0)return'';
 return segments(points).map(group=>{
  if(group.length<2)return''; // A lone sample is a point, never a filled interval.
  const x=p=>Math.max(0,Math.min(WIDTH,(p.at-start)/(end-start)*WIDTH));
  return `${curveGroup(group,key,start,end,peak)} L ${x(group.at(-1))} ${BASE} L ${x(group[0])} ${BASE} Z`;
 }).filter(Boolean).join(' ');
}
export function nearestSample(points,time,toleranceMs=GAP/2){
 let best=null,distance=Infinity;for(const point of points){const d=Math.abs(point.at-time);if(d<distance){best=point;distance=d;}}return distance<=toleranceMs?best:null;
}
export function sampleTime(at){
 const date=new Date(at);return date.toLocaleTimeString('zh-CN',{hour12:false})+'.'+String(date.getMilliseconds()).padStart(3,'0');
}
export function createTrafficChart({document:doc=globalThis.document,reducedMotion=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches??true}={}){
 const $=id=>doc.getElementById(id),svg=$('chart'),wrap=svg.parentElement,tip=$('chart-tooltip'),cursor=$('chart-cursor');
 let model=null,selectedAt=null,pointer=null,lastNewest=null,animations=[],presentationPaused=false;
 const cancelAnimations=()=>{for(const animation of animations)animation.cancel();animations=[];};
 const hide=()=>{tip.hidden=true;cursor.setAttribute('visibility','hidden');selectedAt=null;delete svg.dataset.selectedAt;};
 function show(point){
  if(!point||!model){hide();return;}selectedAt=point.at;svg.dataset.selectedAt=String(point.at);
  const x=Math.max(0,Math.min(WIDTH,(point.at-model.start)/(model.end-model.start)*WIDTH));
  const y=key=>BASE-point[key]/model.max*SPAN;
  const line=$('chart-cursor-line');line.setAttribute('x1',x);line.setAttribute('x2',x);
  const plot=svg.getBoundingClientRect();if(!plot.width||!plot.height){hide();return;}
  for(const key of ['down','up']){const dot=$('chart-cursor-'+key);dot.setAttribute('cx',x);dot.setAttribute('cy',y(key));dot.setAttribute('rx',3.5*WIDTH/plot.width);dot.setAttribute('ry',3.5*CHART_HEIGHT/plot.height);}
  cursor.setAttribute('visibility','visible');tip.hidden=false;
  $('chart-tooltip-time').textContent='采样 '+sampleTime(point.at);
  $('chart-tooltip-down').textContent=formatRate(point.down);$('chart-tooltip-up').textContent=formatRate(point.up);
  const width=wrap.clientWidth,height=wrap.clientHeight,rect=tip.getBoundingClientRect(),px=x/WIDTH*width,py=Math.min(y('up'),y('down'))/CHART_HEIGHT*height;
  const left=Math.max(6,Math.min(width-rect.width-6,px-rect.width/2));
  const top=Math.max(6,Math.min(height-rect.height-6,py-rect.height-12<6?py+12:py-rect.height-12));
  tip.style.left=left+'px';tip.style.top=top+'px';
 }
 function inspect(clientX){
  if(!model)return;const rect=svg.getBoundingClientRect();const fraction=Math.max(0,Math.min(1,(clientX-rect.left)/rect.width));
  show(nearestSample(model.points,model.start+fraction*(model.end-model.start)));
 }
 svg.addEventListener('pointermove',event=>{inspect(event.clientX);pointer=event.pointerType==='touch'?null:event.clientX;});
 svg.addEventListener('pointerdown',event=>{inspect(event.clientX);pointer=event.pointerType==='touch'?null:event.clientX;});
 svg.addEventListener('pointerleave',event=>{if(event.pointerType==='touch')return;pointer=null;hide();});
 svg.addEventListener('pointercancel',()=>{pointer=null;hide();});
 svg.addEventListener('keydown',event=>{
  if(event.key==='Escape'){pointer=null;hide();return;}
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||!model?.points.length)return;
  event.preventDefault();pointer=null;const list=model.points,index=list.findIndex(p=>p.at===selectedAt);
  const i=event.key==='Home'?0:event.key==='End'?list.length-1:index<0?list.length-1:Math.max(0,Math.min(list.length-1,index+(event.key==='ArrowRight'?1:-1)));
  show(list[i]);
 });
 svg.addEventListener('blur',()=>{pointer=null;hide();});
 const pause=()=>{cancelAnimations();pointer=null;hide();};doc.addEventListener('visibilitychange',()=>{if(doc.hidden)pause();});globalThis.addEventListener?.('pagehide',pause);
 return {pause(){presentationPaused=true;cancelAnimations();},resume(){presentationPaused=false;lastNewest=null;},get paused(){return presentationPaused;},render(points,{start,end,max}){
  if(presentationPaused)return;
  model={points,start,end,max};
  for(const key of ['down','up']){$('chart-'+key).setAttribute('d',curvePath(points,key,start,end,max));$('chart-area-'+key).setAttribute('d',areaPath(points,key,start,end,max));}
  const lone=segments(points).filter(group=>group.length===1).map(group=>group[0]);
  const dots=$('chart-isolated');dots.replaceChildren();
  const rect=svg.getBoundingClientRect(),plot={width:rect.width||WIDTH,height:rect.height||CHART_HEIGHT};
  for(const point of lone)for(const key of ['down','up']){const dot=doc.createElementNS('http://www.w3.org/2000/svg','ellipse');dot.setAttribute('cx',(point.at-start)/(end-start)*WIDTH);dot.setAttribute('cy',BASE-point[key]/max*SPAN);dot.setAttribute('rx',2.5*WIDTH/plot.width);dot.setAttribute('ry',2.5*CHART_HEIGHT/plot.height);dot.setAttribute('class','chart-isolated-'+key);dots.append(dot);}
  const newest=points.at(-1)?.at??null;
  if(newest!==lastNewest){cancelAnimations();if(newest!==null&&lastNewest!==null&&!doc.hidden&&!reducedMotion()){
   // Fade only the exact new fills. Geometry, timestamps, peaks and gaps never tween.
   for(const key of ['down','up'])if($('chart-area-'+key).animate)animations.push($('chart-area-'+key).animate([{opacity:.78},{opacity:1}],{duration:180,easing:'ease-out'}));
  }lastNewest=newest;}
  if(pointer!==null)inspect(pointer);else if(selectedAt!==null)show(points.find(point=>point.at===selectedAt));
  if(!points.length)hide();
 },clear(){pause();model=null;lastNewest=null;}};
}
