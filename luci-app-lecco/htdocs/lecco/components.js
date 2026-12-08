export function element(tag, text, className, doc = document) {
 const node=doc.createElement(tag);
 if(text!==undefined&&text!==null)node.textContent=String(text);
 if(className)node.className=className;
 return node;
}

export function card({title, description, content, footer, className = '', doc = document}) {
 const surface=element('section',null,`card ui-card ${className}`.trim(),doc);
 if(title||description){
  const header=element('header',null,'ui-card-header',doc);
  if(title)header.append(element('h2',title,null,doc));
  if(description)header.append(element('p',description,'muted',doc));
  surface.append(header);
 }
 if(content)surface.append(content);
 if(footer)surface.append(footer);
 return surface;
}

export function button(label, action, doc=document) {
 const control=element('button',label,'ui-button',doc);control.type='button';
 control.addEventListener('click',action);return control;
}

export function installDisclosureMenu(menu) {
 const doc=menu.ownerDocument, trigger=menu.querySelector('summary');
 trigger.setAttribute('aria-expanded',String(menu.open));
 menu.addEventListener('toggle',()=>trigger.setAttribute('aria-expanded',String(menu.open)));
 const close=(focus=false)=>{if(!menu.open)return;menu.open=false;if(focus)trigger.focus({preventScroll:true});};
 doc.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))close();});
 menu.addEventListener('focusout',event=>{if(event.relatedTarget&&!menu.contains(event.relatedTarget))close();});
 menu.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&menu.open){event.preventDefault();close(true);return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  const items=[...menu.querySelectorAll('a[href],button:not(:disabled)')];if(!items.length)return;
  event.preventDefault();menu.open=true;
  const active=items.indexOf(doc.activeElement);
  const next=event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(active+1)%items.length:
   (active<0?items.length-1:(active+items.length-1)%items.length);
  items[next].focus({preventScroll:true});
 });
 return close;
}

export function placePopover(panel, trigger, container, win=window) {
 const bounds=container.getBoundingClientRect(),anchor=trigger.getBoundingClientRect();
 const viewport=win.visualViewport;
 const leftEdge=viewport?.offsetLeft??0,topEdge=viewport?.offsetTop??0;
 const rightEdge=leftEdge+(viewport?.width??win.innerWidth),bottomEdge=topEdge+(viewport?.height??win.innerHeight);
 const gap=8, margin=12;
 const maxX=Math.min(bounds.right,rightEdge-margin);
 const minX=Math.max(bounds.left,leftEdge+margin);
 panel.style.maxWidth=`${Math.max(0,maxX-minX)}px`;
 panel.style.left=`${Math.max(minX,Math.min(anchor.left,maxX-panel.offsetWidth))-bounds.left}px`;
 const below=Math.max(0,bottomEdge-anchor.bottom-gap-margin);
 const above=Math.max(0,anchor.top-topEdge-gap-margin);
 const flip=below<Math.min(panel.scrollHeight,275)&&above>below;
 panel.style.maxHeight=`${Math.min(420,flip?above:below)}px`;
 panel.style.transformOrigin=flip?'bottom left':'top left';
 panel.style.top=flip?'auto':`${anchor.bottom-bounds.top+gap}px`;
 panel.style.bottom=flip?`${bounds.bottom-anchor.top+gap}px`:'auto';
}
