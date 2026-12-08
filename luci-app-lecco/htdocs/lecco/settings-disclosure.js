// Native details semantics, bounded on-demand animations; no timer or polling.
export function createSettingsDisclosures(host){
 const win=host.ownerDocument.defaultView,media=win.matchMedia('(prefers-reduced-motion: reduce)'),states=new Map();
 const sync=(section,s)=>{section.dataset.expanded=String(s.target);s.summary.setAttribute('aria-expanded',String(s.target));};
 function complete(section,s){s.serial++;s.height?.cancel();s.fade?.cancel();s.height=s.fade=null;section.open=s.target;section.style.overflow=s.overflow;delete section.dataset.animating;sync(section,s);s.resolve?.(s.target);s.resolve=null;}
 function setOpen(section,next,{animate=true}={}){
  const s=states.get(section);if(!s)return Promise.resolve(false);next=!!next;
  if(!s.height&&section.open===next){s.target=next;sync(section,s);return Promise.resolve(next);}
  const start=section.getBoundingClientRect().height,opacity=Number(win.getComputedStyle(s.body).opacity);
  s.serial++;s.height?.cancel();s.fade?.cancel();s.height=s.fade=null;s.resolve?.(s.target);s.resolve=null;s.target=next;sync(section,s);
  if(!next&&s.body.contains(host.ownerDocument.activeElement))s.summary.focus({preventScroll:true});
  section.open=true;section.style.overflow=s.overflow;
  const border=win.getComputedStyle(section),end=next?section.getBoundingClientRect().height:s.summary.getBoundingClientRect().height+parseFloat(border.borderTopWidth||0)+parseFloat(border.borderBottomWidth||0);
  if(!animate||media.matches||typeof section.animate!=='function'){complete(section,s);return Promise.resolve(next);}
  section.style.overflow='hidden';section.dataset.animating='true';const serial=s.serial;
  s.height=section.animate([{height:start+'px'},{height:end+'px'}],{duration:200,easing:'cubic-bezier(.2,.7,.2,1)',fill:'both'});
  s.fade=s.body.animate([{opacity:next?(start<=s.summary.getBoundingClientRect().height+3?0:opacity):opacity},{opacity:next?1:0}],{duration:180,easing:'ease-out',fill:'both'});
  const result=new Promise(resolve=>s.resolve=resolve);s.height.onfinish=()=>{if(serial===s.serial)complete(section,s);};return result;
 }
 for(const section of host.querySelectorAll('.settings-section')){
  const summary=section.querySelector(':scope > summary'),body=section.querySelector(':scope > .settings-section-body');if(!summary||!body)continue;
  const s={summary,body,target:section.open,serial:0,height:null,fade:null,resolve:null,overflow:section.style.overflow};states.set(section,s);sync(section,s);
  s.click=e=>{e.preventDefault();void setOpen(section,!s.target);};s.toggle=()=>{if(!s.height){s.target=section.open;sync(section,s);}};
  summary.addEventListener('click',s.click);section.addEventListener('toggle',s.toggle);
 }
 const settle=()=>{for(const[section,s]of states)complete(section,s);};const motion=()=>{if(media.matches)settle();};media.addEventListener?.('change',motion);
 return{setOpen,settle,destroy(){settle();for(const[section,s]of states){s.summary.removeEventListener('click',s.click);section.removeEventListener('toggle',s.toggle);}media.removeEventListener?.('change',motion);states.clear();}};
}
