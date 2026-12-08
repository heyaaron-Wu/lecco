const messages={
 PERMISSION:'未授权',
 AUTH:'登录失败或会话已过期',
 UNAVAILABLE:'授权服务暂不可用',
 TIMEOUT:'授权检查超时',
 BUSY_LOCK:'其他管理操作正在进行，请稍后检查',
 SESSION_CONFLICT:'已有配置事务，请稍后授权',
 CLEANUP_FAILED:'会话清理未确认，请停止控制',
 SCHEMA:'授权响应格式异常',
 DISABLED:'Lecco 已停用'
};

export function attachManagementAccess(host,{client,summary,logoutHref='/cgi-bin/luci/admin/logout'}){
 const doc=host.ownerDocument;
 const element=(name,text,cls)=>{
  const el=doc.createElement(name);
  if(text)el.textContent=text;
  if(cls)el.className=cls;
  return el;
 };
 let busy=false,visible=false,lastReadAt=null;
 const header=element('div',null,'management-access-header');
 const status=element('span','尚未检查','state');
 status.setAttribute('role','status');
 const title=element('h2','当前授权');
 const hint=element('p','通过 LuCI 授权可执行节点切换、模式变更、流量重置及套餐设置。','muted');
 const controls=element('div',null,'management-access-actions');
 const acquire=element('button','获取管理权限','primary');
 const check=element('button','检查状态');
 acquire.type=check.type='button';
 const exit=element('a','退出 LuCI 会话');
 exit.href=logoutHref;
 exit.title='退出当前浏览器的 LuCI 会话';
 controls.append(acquire,check,exit);
 header.append(title,status);

 const form=element('form',null,'management-access-form lecco-auth-form');
 form.setAttribute('aria-label','获取管理权限');
 form.autocomplete='off';
 const fields=element('div',null,'auth-fields');
 const nameLabel=element('label','LuCI 用户名');
 const passLabel=element('label','LuCI 密码');
 const user=element('input'),password=element('input');
 user.type='text';
 user.autocomplete='username';
 user.required=true;
 user.maxLength=64;
 password.type='password';
 password.autocomplete='off';
 password.required=true;
 password.maxLength=512;
 nameLabel.append(user);passLabel.append(password);
 fields.append(nameLabel,passLabel);
 const actions=element('div',null,'auth-actions');
 const submit=element('button','授权并继续','auth-submit');
 const cancel=element('button','取消','auth-cancel');
 submit.type='submit';cancel.type='button';
 actions.append(submit,cancel);
 const error=element('p',null,'auth-feedback');
 error.setAttribute('role','alert');
 form.append(fields,actions,error);
 form.hidden=error.hidden=true;
 host.append(header,hint,controls,form);

 function update(label,condition){
  status.textContent=label;
  status.dataset.state=condition;
  if(summary){
   summary.textContent=condition==='connected'?'已授权':condition==='loading'?'检查中':condition==='degraded'?'状态未知':label;
   summary.dataset.state=condition;
  }
  acquire.hidden=client.allowed||!form.hidden;
  exit.hidden=!client.allowed;
  check.disabled=submit.disabled=cancel.disabled=acquire.disabled=busy;
  form.setAttribute('aria-busy',String(busy));
 }
 function clearForm(){
  password.value=user.value='';
  form.hidden=error.hidden=true;
  error.textContent='';
 }
 async function readStatus(){
  if(busy||client.busy)return;
  busy=true;update('检查中…','loading');
  try{
   await client.status();
   clearForm();
   update('已授权','connected');
  }catch(problem){
   const denied=['PERMISSION','AUTH'].includes(problem.message);
   update(denied?'未授权':messages[problem.message]??'无法确认授权状态',denied?'unknown':'degraded');
  }finally{
   lastReadAt=Date.now();
   busy=false;
   update(status.textContent,status.dataset.state);
  }
 }
 acquire.onclick=()=>{
  form.hidden=false;
  update(status.textContent,status.dataset.state);
  user.focus({preventScroll:true});
 };
 check.onclick=()=>void readStatus();
 cancel.onclick=()=>{clearForm();update(status.textContent,status.dataset.state);acquire.focus({preventScroll:true});};
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  const username=user.value.trim();
  let secret=password.value;
  if(!username||!secret)return;
  password.value='';
  error.hidden=true;
  busy=true;update('正在授权并读回…','loading');
  try{
   const login=client.login(username,secret);
   secret=null;
   await login;
   lastReadAt=Date.now();clearForm();update('已授权','connected');
  }catch(problem){
   const denied=['PERMISSION','AUTH'].includes(problem.message);
   update(denied?'授权未取得':'无法确认授权状态',denied?'unknown':'degraded');
   if(visible){
    error.textContent=messages[problem.message]??'授权未完成，请重试';
    error.hidden=false;
    password.focus({preventScroll:true});
   }
  }finally{
   busy=false;
   update(status.textContent,status.dataset.state);
  }
 });
 exit.onclick=()=>{
  doc.dispatchEvent(new doc.defaultView.Event('lecco-management-logout'));
  lastReadAt=null;clearForm();update('尚未检查','unknown');
 };
 doc.defaultView.addEventListener('pagehide',clearForm);
 update('尚未检查','unknown');
 return{
  enter(){visible=true;return readStatus();},
  preview(){
   const recent=lastReadAt!==null&&Date.now()-lastReadAt<30000;
   if(!recent||status.dataset.state==='connected'&&!client.allowed)return readStatus();
  },
  leave(){visible=false;clearForm();}
 };
}
