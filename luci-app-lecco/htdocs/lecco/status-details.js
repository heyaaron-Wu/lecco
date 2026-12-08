import{reachabilitySummary}from'./reachability.js';
import{placePopover}from'./components.js';
const labels={unverified:'未检测',checking:'检测中',success:'成功',failure:'失败',timeout:'超时',error:'无法完成检测'};
const reasons={HTTP_VERIFIED:'已核验公开资源HTTP响应',HTTP_ERROR:'资源返回 HTTP 错误，不等于整站离线',HEAD_UNSUPPORTED:'资源返回不支持 HEAD，访问结果未知',REDIRECT_UNVERIFIED:'资源要求重定向，访问结果未知',OPAQUE_RESPONSE:'结果未知：收到响应，但浏览器不允许读取HTTP状态',NETWORK_OR_BROWSER_POLICY:'浏览器未提供可验证的响应。CORS、重定向、DNS、TLS 或传输失败在此无法区分',RESPONSE_UNVERIFIED:'结果未知：响应不可核验',TIMEOUT:'结果未知：超出检测时限，不能据此断言整站离线',PAGE_HIDDEN:'页面隐藏，已停止检测',CANCELLED:'已取消'};
export function createStatusDetails({strip,panel,controller,getSummary=()=>({})}){
 const doc=panel.ownerDocument,make=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const win=doc.defaultView;
 let active=null,trigger=null,reach=controller.state,closed=false;
 const heading=make('div',undefined,'status-detail-heading'),title=make('h2'),close=make('button','关闭','status-detail-close'),body=make('div',undefined,'status-detail-body');title.id='status-floating-title';close.type='button';close.setAttribute('aria-label','关闭状态详情');heading.append(title,close);const content=make('div',undefined,'status-detail-content');content.append(heading,body);panel.append(content);panel.hidden=true;
 let startButton=null,cancelButton=null;
 function tick(){if(!startButton)return;const wait=Math.max(0,Math.ceil((reach.nextAt-Date.now())/1000));startButton.disabled=reach.running||reach.hidden||wait>0;startButton.textContent=reach.running?'检测中…':wait?'再次检测 · '+wait+'秒':'开始检测';if(cancelButton)cancelButton.hidden=!reach.running;}
 function render(){
  if(!active||closed)return;title.textContent=getSummary(active).title??active;const focused=doc.activeElement===startButton?'start':doc.activeElement===cancelButton?'cancel':null,expanded=new Set([...body.querySelectorAll('.reachability-target')].filter(n=>n.querySelector('details')?.open).map(n=>n.dataset.target));startButton=cancelButton=null;
  if(active==='互联网可达性'){
   body.replaceChildren();
   body.append(make('p','浏览器侧 · 使用当前浏览器网络路径，不能代表路由器直接联网。','muted'));
   const actions=make('div',undefined,'reachability-actions');startButton=make('button','开始检测');startButton.type='button';startButton.addEventListener('click',()=>{void controller.start().then(ok=>{if(!ok&&!controller.state.running){const msg=body.querySelector('.reachability-feedback');if(msg)msg.textContent=controller.state.lastError?'浏览器协调检测失败，请稍后重试。':'正在冷却、页面隐藏或其他标签正在检测，请稍后再试。';}});});cancelButton=make('button','取消检测');cancelButton.type='button';cancelButton.addEventListener('click',()=>controller.cancel());actions.append(startButton,cancelButton);body.append(actions,make('p','', 'reachability-feedback'));
   const grid=make('div',undefined,'reachability-grid'),visible=(reach.targets??[]).filter(target=>!target.hidden);
   if(!visible.length)grid.append(make('p','当前没有显示目标，请前往设置开启至少一个检测目标。','muted'));
   for(const target of visible){const row=reach.rows.find(r=>r.id===target.id)??{state:'unverified',elapsedMs:null,code:null,at:null},card=make('article',undefined,'reachability-target');card.dataset.target=target.id;card.dataset.state=row.state;const h=make('div',undefined,'reachability-target-title');h.append(make('strong',target.name),make('span',target.region,'muted'));const resultLabel=row.code==='NETWORK_OR_BROWSER_POLICY'?'无法确认是否可访问':labels[row.state];card.append(h,make('small',new URL(target.url).hostname,'reachability-origin'),make('p',resultLabel+(row.state==='success'&&row.verifiedHTTP&&row.elapsedMs!==null?' · HEAD '+row.elapsedMs+' ms':''),'reachability-result'));if(row.code)card.append(make('p',(reasons[row.code]??row.code)+(row.httpStatus==null?'':' · HTTP '+row.httpStatus),'muted'));const details=make('details'),summary=make('summary','检测详情');details.open=expanded.has(target.id);details.append(summary,make('p',target.url),...(target.preset==='custom'?[make('p','自定义域名的目的IP由浏览器和DNS决定，Lecco未独立核验；仅填写公开网站。')]:[]),make('p','来源：浏览器侧；HEAD公开资源，不发送凭据，不读取响应正文。'),make('p',row.at?'检测结束：'+new Date(row.at).toLocaleTimeString('zh-CN',{hour12:false}):'尚无本次有效检测记录'));card.append(details);grid.append(card);}
   body.append(grid,make('p','打开或刷新页面时自动检测，也可手动检测。最多 2 个并发，每项 4 秒，手动检测间隔 60 秒。','muted'));tick();
  if(focused==='start')startButton?.focus({preventScroll:true});if(focused==='cancel'&&!cancelButton?.hidden)cancelButton?.focus({preventScroll:true});
  }else{
   const value=getSummary(active);
   let current=body.querySelector('.status-float-value');
   if(!current){
    current=make('p',undefined,'status-float-value');
    const technical=make('details');
    technical.append(make('summary','接口与数据来源'),make('p',undefined,'muted uplink-note'));
    const link=make('a','查看设备详情 →');link.href='#more';
    body.replaceChildren(current,make('p',undefined,'muted uplink-summary'),technical,link);
   }
   current.textContent=value.text??'等待上行数据';
   body.querySelector('.uplink-summary').textContent=value.summary??'等待可核验的上行状态。';
   body.querySelector('.uplink-note').textContent=value.detail??'等待上行数据';
  }
 }
 function place(){
  if(!trigger||panel.hidden)return;
  placePopover(panel,trigger,strip,win);
 }
 function dismiss(restore=false){
  if(!active)return;
  const previous=trigger;
  previous.setAttribute('aria-expanded','false');
  active=null;trigger=null;panel.hidden=true;startButton=cancelButton=null;
  body.replaceChildren();
  if(restore)previous.focus({preventScroll:true});
 }
 function click(event){
  const button=event.target.closest?.('button[data-status-kind]');
  if(!button||!strip.contains(button))return;
  if(button===trigger){dismiss(true);return;}
  dismiss();
  trigger=button;active=button.dataset.statusKind;
  trigger.setAttribute('aria-expanded','true');
  panel.hidden=false;render();place();
  close.focus({preventScroll:true});
 }
 const outside=event=>{if(active&&!panel.contains(event.target)&&!trigger.contains(event.target))dismiss();};
 const escape=event=>{if(active&&event.key==='Escape'){event.preventDefault();dismiss(true);}};
 strip.addEventListener('click',click);
 panel.addEventListener('toggle',place,true);
 doc.addEventListener('pointerdown',outside);
 doc.addEventListener('keydown',escape);
 win.addEventListener('resize',place);
 win.visualViewport?.addEventListener('resize',place);
 win.visualViewport?.addEventListener('scroll',place);
 win.addEventListener('scroll',place,{passive:true});
 close.onclick=()=>dismiss(true);
 return{
  update(value){
   reach=value;
   const summary=reachabilitySummary(value.rows,value.running);
   const item=strip.querySelector('[data-status-kind="互联网可达性"]');
   if(item){item.querySelector('strong').textContent=summary.label;item.dataset.state=summary.condition;}
   if(active==='互联网可达性'){render();place();}
  },
  refresh(kind){if(active===kind){render();place();}},
  tick,settle:dismiss,dismiss,
  close(){
   dismiss();closed=true;controller.close();
   strip.removeEventListener('click',click);
   panel.removeEventListener('toggle',place,true);
   doc.removeEventListener('pointerdown',outside);
   doc.removeEventListener('keydown',escape);
   win.removeEventListener('resize',place);
   win.visualViewport?.removeEventListener('resize',place);
   win.visualViewport?.removeEventListener('scroll',place);
   win.removeEventListener('scroll',place);
  }
 };
}
