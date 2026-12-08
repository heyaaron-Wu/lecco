'use strict';
'require view';
'require rpc';
var status=rpc.declare({object:'lecco.control',method:'status',raise:true});
var enable=rpc.declare({object:'lecco.control',method:'set_enabled',params:['enabled'],raise:true});
// A lost RPC must not leave the switch in an infinite loading state. A timed
// out write is uncertain: disable further control rather than resend it.
function bounded(work){return new Promise(function(resolve,reject){var timer=setTimeout(function(){reject(Error('TIMEOUT'));},8000);Promise.resolve(work).then(function(value){clearTimeout(timer);resolve(value);},function(error){clearTimeout(timer);reject(error);});});}
return view.extend({handleSaveApply:null,handleSave:null,handleReset:null,render:function(){
 var style=E('style',{},`
 #lecco-control.lecco-control{box-sizing:border-box;width:100%;max-width:44rem;margin:0;padding:1.3rem;border:1px solid rgba(127,127,127,.22);border-top:3px solid #1976cf;border-radius:14px;background:rgba(127,127,127,.035);color:inherit;box-shadow:0 2px 8px rgba(0,0,0,.025);}
 #lecco-control .lecco-card-header{display:flex;align-items:center;justify-content:space-between;gap:.8rem;}
 #lecco-control .lecco-heading{margin:0;padding:0;border:0;border-radius:0;background:none!important;box-shadow:none;font:650 1.2rem/1.4 system-ui,sans-serif;letter-spacing:.01em;color:inherit;}
 #lecco-control .lecco-heading::before,#lecco-control .lecco-heading::after{content:none!important;display:none!important;}
 #lecco-control .lecco-caption{margin:.45rem 0 1.1rem;padding:0;font:.85rem/1.6 system-ui,sans-serif;color:inherit;opacity:.75;}
 #lecco-control .lecco-badge{display:inline-flex;align-items:center;gap:.35rem;flex-shrink:0;min-height:1.6rem;padding:.15rem .55rem;border:1px solid rgba(127,127,127,.2);border-radius:999px;font:.75rem/1.4 system-ui,sans-serif;background:rgba(127,127,127,.08);color:inherit;}
 #lecco-control .lecco-badge[data-kind=enabled]{color:inherit;font-weight:600;background:rgba(25,118,207,.1);border-color:rgba(25,118,207,.22);}
 #lecco-control .lecco-badge[data-kind=error]{color:inherit;border-color:rgba(186,120,27,.35);background:rgba(186,120,27,.1);}
 #lecco-control .lecco-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.8rem 1.5rem;padding:1rem 0;border-top:1px solid rgba(127,127,127,.16);border-bottom:1px solid rgba(127,127,127,.16);margin:0;}
 #lecco-control button.lecco-toggle{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:.75rem;min-height:2.75rem;cursor:pointer;font:600 .95rem/1.4 system-ui,sans-serif;color:inherit;border-radius:8px;padding:0 .2rem;transition:background-color 150ms;}
 #lecco-control button.lecco-toggle:hover{background:rgba(127,127,127,.08);}
 #lecco-control button.lecco-toggle:active{background:rgba(25,118,207,.1);}
 #lecco-control button.lecco-toggle::before,#lecco-control button.lecco-toggle::after{content:none!important;display:none!important;}
 #lecco-control .lecco-track{display:block;position:relative;flex:0 0 2.75rem;width:2.75rem;height:1.5rem;box-sizing:border-box;padding:.2rem;border:0;border-radius:1rem;background:#8c959f;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08);}
 #lecco-control .lecco-thumb{display:block;width:1.1rem;height:1.1rem;border:0;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.16);transition:transform .15s;}
 #lecco-control .lecco-track::before,#lecco-control .lecco-track::after,#lecco-control .lecco-thumb::before,#lecco-control .lecco-thumb::after{content:none!important;display:none!important;}
 #lecco-control .lecco-toggle[aria-checked=true] .lecco-track{background:#1976cf;}
 #lecco-control .lecco-toggle[aria-checked=true] .lecco-thumb{transform:translateX(1.25rem);}
 #lecco-control .lecco-toggle:focus-visible,#lecco-control a:focus-visible{outline:2px solid #3899ed;outline-offset:3px;}
 #lecco-control .lecco-toggle:disabled{opacity:.55;cursor:wait;}
 #lecco-control [role=status]{display:block;max-width:100%;margin:.9rem 0 .2rem;padding:0;background:transparent;color:inherit;font:.85rem/1.6 system-ui,sans-serif;overflow-wrap:anywhere;}
 #lecco-control .lecco-health{display:block;margin:0;padding:0;font:.76rem/1.6 system-ui,sans-serif;color:inherit;opacity:.7;}
 #lecco-control a.lecco-open{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:2.65rem;padding:.5rem 1rem;border:1px solid #1976cf;border-radius:8px;background:#1976cf;color:#fff!important;text-shadow:none;font:600 .9rem/1.4 system-ui,sans-serif;text-decoration:none;white-space:normal;transition:background-color 150ms,box-shadow 150ms;}
 #lecco-control a.lecco-open:hover{background:#1268b8;box-shadow:0 2px 6px rgba(25,118,207,.18);}
 #lecco-control a.lecco-open:active{background:#0d579d;box-shadow:none;}
 @media(max-width:430px){#lecco-control.lecco-control{padding:1rem;}#lecco-control .lecco-row{gap:.6rem;}#lecco-control .lecco-heading{font-size:1.15rem;}#lecco-control a.lecco-open{flex:1;min-width:8rem;}}
 @media(prefers-reduced-motion:reduce){#lecco-control .lecco-thumb,#lecco-control .lecco-toggle,#lecco-control a.lecco-open{transition:none;}}
 `),toggle=E('button',{type:'button',role:'switch','aria-label':'启用 Lecco','aria-checked':'false','class':'lecco-toggle'},[
 E('span',{'class':'lecco-track','aria-hidden':'true'},[E('span',{'class':'lecco-thumb'})]),E('span',{},'启用 Lecco')
 ]),state=E('p',{role:'status','aria-live':'polite'},'正在读取状态…');
 var badge=E('span',{'class':'lecco-badge','data-kind':'checking'},'检查中'),health=E('small',{'class':'lecco-health'},'数据接口健康尚未检测；开关状态不代表接口健康。');
 var container=E('section',{id:'lecco-control','aria-label':'Lecco 控制','class':'lecco-control is-busy'},[
 style,E('div',{'class':'lecco-card-header'},[E('h2',{'class':'lecco-heading'},'Lecco'),badge]),E('p',{'class':'lecco-caption'},'管理独立看板的数据访问，静态页面始终可以打开。'),E('div',{'class':'lecco-row'},[toggle,E('a',{href:'/lecco/',target:'_blank',rel:'noopener noreferrer','class':'lecco-open'},'打开 Lecco')]),state,health
 ]),current=false;
 function show(r){if(r?.schema!=='LECCO-CONTROL-1'||r.error||typeof r.enabled!=='boolean')throw Error('STATE');current=r.enabled;toggle.setAttribute('aria-checked',String(current));badge.textContent=r.enabled?'已启用':'未启用';badge.dataset.kind=r.enabled?'enabled':'disabled';state.textContent=r.enabled?'开关已读回：数据访问已启用。':'开关已读回：数据访问已关闭，静态页面仍可打开。';health.textContent='数据接口健康尚未检测；管理开关读回不代表接口健康。';container.classList.remove('is-busy');}
 toggle.disabled=true;
 bounded(status()).then(function(r){show(r);toggle.disabled=false;}).catch(function(){container.classList.remove('is-busy');badge.textContent='状态未知';badge.dataset.kind='error';state.textContent='状态读取失败、超时或无管理权限；不会更改开关。';health.textContent='管理状态接口访问异常；数据健康未确认。';});
 toggle.addEventListener('click',function(){var desired=!current;toggle.disabled=true;container.classList.add('is-busy');badge.textContent='保存中';badge.dataset.kind='checking';state.textContent='正在保存开关状态…';bounded(enable(desired)).then(show).catch(function(error){if(error?.message==='TIMEOUT'){badge.textContent='结果未知';badge.dataset.kind='error';health.textContent='管理响应未确认；数据健康未检测。';state.textContent='操作超时，结果未知；不会重发，请重新打开读取实际状态。';throw error;}return bounded(status()).then(function(r){show(r);state.textContent+=' · 上次操作未确认，已重新读取实际状态';}).catch(function(){toggle.setAttribute('aria-checked',String(current));toggle.disabled=true;badge.textContent='状态未知';badge.dataset.kind='error';health.textContent='管理状态接口访问异常；数据健康未确认。';state.textContent='状态未知或权限不足；未执行强制恢复，请重新打开核对。';throw Error('STATE_UNKNOWN');});}).then(function(){toggle.disabled=false;container.classList.remove('is-busy');},function(){container.classList.remove('is-busy');});});
 return container;
}});
