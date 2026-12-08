// Small, on-demand motion helper for a panel whose inner content owns padding/border.
// It deliberately has no timers, polling, network access, or focus management.
export function createPanelMotion(panel,content){
 const win=panel?.ownerDocument?.defaultView;
 const media=win?.matchMedia?.('(prefers-reduced-motion: reduce)');
 let target=!panel?.hidden,serial=0,height=null,fade=null,resolve=null,closed=false;
 const naturalMargin=()=>{
  const previous=content?.style.marginBottom??'';if(content)content.style.marginBottom='';
  const value=Number.parseFloat(win?.getComputedStyle?.(content)?.marginBottom??'18');
  if(content)content.style.marginBottom=previous;
  return Number.isFinite(value)?value:18;
 };
 const sync=next=>{
  target=!!next;
  if(panel)panel.dataset.expanded=String(target);
 };
 const cancel=()=>{
  height?.cancel?.(); fade?.cancel?.(); height=fade=null;
 };
 const complete=next=>{
  serial++;cancel();resolve?.(!!next);resolve=null;
  sync(next);
  if(panel){delete panel.dataset.animating;panel.style.height='';panel.style.overflow='';panel.hidden=!next;}
  if(content){content.style.opacity='';content.style.marginBottom='';}
 };
 const settle=()=>complete(target);
 function setOpen(next,{animate=true}={}){
  if(closed||!panel||!content)return Promise.resolve(false);
  next=!!next;
  if(!height&&!fade&&panel.hidden===!next){sync(next);return Promise.resolve(next);}
  const currentHeight=panel.getBoundingClientRect().height;
  const currentOpacity=Number(win?.getComputedStyle?.(content)?.opacity??'1');
  const margin=naturalMargin();
  const wasHidden=panel.hidden;
  sync(next);
  serial++;cancel();resolve?.(target);resolve=null;
  panel.hidden=false;
  panel.style.overflow='hidden';
  const start=wasHidden?0:currentHeight;
  content.style.marginBottom=next?`${margin}px`:'0px';
  panel.style.height='';
  const naturalHeight=panel.getBoundingClientRect().height;
  const end=next?naturalHeight:0;
  if(!animate||media?.matches||typeof panel.animate!=='function'){
   complete(next);return Promise.resolve(next);
  }
  panel.style.height=`${start}px`;
  panel.dataset.animating='true';
  const epoch=serial;
  height=panel.animate([{height:`${start}px`},{height:`${end}px`}],{duration:200,easing:'cubic-bezier(.2,.7,.2,1)',fill:'both'});
  fade=content.animate([{opacity:next?(start<=1?0:currentOpacity):currentOpacity},{opacity:next?1:0}],{duration:180,easing:'ease-out',fill:'both'});
  const result=new Promise(ok=>{resolve=ok;});
  height.onfinish=()=>{
   if(epoch!==serial)return;
   delete panel.dataset.animating;
   complete(next);
  };
  return result;
 }
 const motion=()=>{if(media?.matches)settle();};
 media?.addEventListener?.('change',motion);
 if(panel){panel.hidden=!target;panel.dataset.expanded=String(target);}
 return{setOpen,settle,destroy(){closed=true;settle();media?.removeEventListener?.('change',motion);}};
}
