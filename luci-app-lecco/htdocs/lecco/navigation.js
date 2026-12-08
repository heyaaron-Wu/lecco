const stateKey = 'leccoNavigation';

export function attachNavigation({ views, defaultParent, render, capture, restore, content, dismiss }) {
 const known = view => Object.hasOwn(views, view);
 const fromHash = () => {
  const hash = location.hash.slice(1);
  if (hash === 'settings/modules') return 'more';
  return known(hash) ? hash : 'overview';
 };
 const reduce = matchMedia('(prefers-reduced-motion: reduce)');
 const recent = new Map();
 const page = () => {
  const data = history.state?.[stateKey];
  return data && typeof data.id === 'string' && Number.isSafeInteger(data.index) &&
   data.view === fromHash() && (data.origin === null || known(data.origin)) ? data : null;
 };
 const create = (view, index, origin = null, child = false) => ({
  view, index, origin, child, id: window.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
 });
 const write = (entry, replace) => history[replace ? 'replaceState' : 'pushState'](
  {...(replace ? history.state : null), [stateKey]:entry}, '', '#'+entry.view);
 let current = page() ?? create(fromHash(),0);
 if (!page()) write(current,true);
 history.scrollRestoration = 'manual';
 let timer, epoch=0, transition;
 const motionClasses=['enter-page','enter-child','enter-parent'];
 function stopMotion(){
  transition?.skipTransition();
  transition=null;
  content.classList.remove(...motionClasses);
 }
 const settleReducedMotion=()=>{if(reduce.matches)stopMotion();};
 reduce.addEventListener?.('change',settleReducedMotion);
 const remember = (persist=false) => {
  if (document.documentElement.dataset.view !== current.view) return;
  const ui = {scrollY:window.scrollY, panels:capture(current.view)};
  recent.delete(current.id);
  recent.set(current.id,ui);
  if (recent.size>64) recent.delete(recent.keys().next().value);
  if (persist && page()?.id===current.id) {
   current = {...current,ui};
   try { write(current,true); } catch { /* value remains in the bounded in-document map */ }
  }
 };
 const schedule = () => {
  clearTimeout(timer);
  timer=setTimeout(()=>remember(true),260);
 };
 function show(next, mode) {
  clearTimeout(timer);
  current = next;
  const token=++epoch;
  stopMotion();
  dismiss();
  const ui = recent.get(next.id) ?? next.ui;
  const commit = () => {
   if (token!==epoch) return;
   const parent = next.origin ?? defaultParent(next.view);
   render(next.view,parent);
   restore(next.view,ui?.panels);
   window.scrollTo(0,Number.isFinite(ui?.scrollY)?Math.max(0,ui.scrollY):0);
   if(document.activeElement?.closest('[hidden]'))content.focus({preventScroll:true});
  };
  document.documentElement.dataset.routeMotion=mode??'none';
  if (!mode || reduce.matches || document.hidden) { commit(); return; }
  if (typeof document.startViewTransition==='function') {
   try {
    const active=document.startViewTransition(commit);
    transition=active;
    active.ready.catch(()=>{});
    active.finished.catch(()=>{}).finally(()=>{if(transition===active)transition=null;});
    return;
   } catch { /* use the same render operation with CSS motion */ }
  }
  commit();
  requestAnimationFrame(()=>{ if(token===epoch&&!reduce.matches)content.classList.add('enter-'+mode); });
 }
 function go(view, {context = true, replace = false} = {}) {
  if (!known(view) || current.view===view) return;
  remember(true);
  const entry=create(view,current.index+(replace?0:1),context&&!replace?current.view:null,context&&!replace);
  write(entry,replace);
  show(entry,replace?'parent':entry.child?'child':'page');
 }
 function back() {
  if (current.origin && current.index>0) history.back();
  else { const parent=defaultParent(current.view); if(parent)go(parent,{context:false,replace:true}); }
 }
 function skip() {content.dataset.skipTarget='';content.focus({preventScroll:true});}
 content.addEventListener('blur',()=>delete content.dataset.skipTarget);
 function external() {
  if (location.hash==='#content') {skip();return;}
  const knownEntry=page();
  if (knownEntry?.id===current.id) return;
  const old=current;
  remember();
  const destination=fromHash();
  const child=defaultParent(destination)===old.view;
  const entry=knownEntry??create(destination,old.index+1,child?old.view:null,child);
  if (!knownEntry) write(entry,true);
  const returning=entry.index<old.index&&(old.child||old.origin===entry.view);
  show(entry,returning?'parent':entry.index>old.index&&entry.child?'child':'page');
 }
 document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
  const anchor=event.target.closest?.('a[href^="#"]');
  if(!anchor || anchor.target || anchor.hasAttribute('download')) return;
  const target=anchor.getAttribute('href').slice(1);
  if(target==='content'){event.preventDefault();skip();return;}
  if(!known(target))return;
  event.preventDefault();
  if(anchor.matches('.precision-back,[data-route-back]'))back();
  else go(target,{context:!anchor.matches('[data-nav],.brand')});
 });
 window.addEventListener('popstate',external);
 window.addEventListener('hashchange',external);
 window.addEventListener('scroll',schedule,{passive:true});
 for(const type of ['input','change','click','toggle'])content.addEventListener(type,schedule,true);
 content.addEventListener('scroll',schedule,{passive:true,capture:true});
 window.addEventListener('pagehide',()=>remember(true));
 const selection = content.ownerDocument;
 selection.addEventListener('visibilitychange',()=>{if(selection.hidden)remember(true);});
 show(current);
 return {go};
}

export function attachNavigationIndicator(host, selector) {
 const indicator=host.ownerDocument.createElement('span');
 indicator.className='ui-nav-indicator';indicator.setAttribute('aria-hidden','true');host.prepend(indicator);
 const position=()=>{
  const active=host.querySelector(`${selector}[aria-current="page"]`);
  if (!active) {indicator.hidden=true;return;}
  const outer=host.getBoundingClientRect(),target=active.getBoundingClientRect();
  indicator.hidden=target.width===0;
  if(indicator.hidden)return;
  indicator.style.width=`${target.width}px`;
  indicator.style.height=`${target.height}px`;
  indicator.style.transform=`translate3d(${target.left-outer.left-host.clientLeft+host.scrollLeft}px,${target.top-outer.top-host.clientTop+host.scrollTop}px,0)`;
 };
 new ResizeObserver(position).observe(host);
 host.addEventListener('scroll',position,{passive:true});
 return position;
}
