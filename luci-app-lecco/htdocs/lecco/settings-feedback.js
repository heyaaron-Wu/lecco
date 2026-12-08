// UI-only feedback lifecycle. No polling, persistence, or network requests.
export const SUCCESS_FEEDBACK_MS=4000;
export function createSettingsFeedback(host,{setTimer=setTimeout,clearTimer=clearTimeout}={}){
 const pending=new Map();let destroyed=false,lastEditor=null;
 const clearSuccess=()=>{for(const[node,job]of pending){clearTimer(job);if(node.dataset.state==='success'){node.textContent='';delete node.dataset.state;}}pending.clear();};
 const show=(node,message,state='success')=>{
  if(destroyed||!node)return;clearSuccess();node.textContent=message;node.dataset.state=state;
  if(state==='success'&&message){const job=setTimer(()=>{if(pending.get(node)!==job)return;pending.delete(node);if(node.dataset.state==='success'){node.textContent='';delete node.dataset.state;}},SUCCESS_FEEDBACK_MS);pending.set(node,job);}
 };
 const action=()=>clearSuccess();
 const focus=e=>{const editor=e.target.closest?.('.setting-target-row,.setting-item,.settings-section');if(editor!==lastEditor){clearSuccess();lastEditor=editor;}};
 const toggle=e=>{if(e.target.tagName==='DETAILS'&&!e.target.open)clearSuccess();};
 for(const type of['click','input','change','submit'])host.addEventListener(type,action,true);
 host.addEventListener('focusin',focus,true);host.addEventListener('toggle',toggle,true);
 return{show,clearSuccess,hint(node,message){if(!['error','warning'].includes(node?.dataset.state))show(node,message,'hint');},destroy(){clearSuccess();destroyed=true;for(const type of['click','input','change','submit'])host.removeEventListener(type,action,true);host.removeEventListener('focusin',focus,true);host.removeEventListener('toggle',toggle,true);},get pending(){return pending.size;}};
}
