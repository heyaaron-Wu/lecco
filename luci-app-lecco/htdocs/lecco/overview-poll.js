// Single-owner polling for the existing fixed read-only overview. No retries inside a round.
const SOFT=new Set(['BUSY','BUSY_LOCK','RATE_LIMIT','TIMEOUT','TRANSPORT','UPSTREAM','UNAVAILABLE','BRIDGE_UNAVAILABLE']);
export function createOverviewPoller({read,onResult,now=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let stopped=true,hidden=false,timer=null,request=null,lastStart=-Infinity,failures=0,blocked=false,nextAt=0;
 const clear=()=>{if(timer!==null)clearTimer(timer);timer=null;};
 const schedule=delay=>{clear();if(!stopped&&!hidden&&!blocked){nextAt=now()+Math.max(0,delay);timer=setTimer(()=>{timer=null;nextAt=0;void run();},Math.max(0,delay));}};
 async function run(){
  if(stopped||hidden||blocked||request)return;
  const controller=new AbortController(),r={controller,timeout:null};request=r;lastStart=now();
  let rejectDeadline;const deadline=new Promise((_,reject)=>{rejectDeadline=reject;});r.cancelDeadline=()=>rejectDeadline(Object.assign(Error('CANCELLED'),{code:'CANCELLED'}));
  r.timeout=setTimer(()=>{rejectDeadline(Object.assign(Error('TIMEOUT'),{code:'TIMEOUT'}));controller.abort();},22000);
  try{
   onResult?.({state:'loading',at:now()});
   const packet=await Promise.race([Promise.resolve().then(()=>read({signal:controller.signal})),deadline]);
   if(stopped||hidden||request!==r||controller.signal.aborted)return;
   failures=0;onResult?.({state:'available',packet,at:now()});schedule(15000);
  }catch(error){
   if(stopped||hidden||request!==r)return;
   const code=String(error?.code??error?.message??'BRIDGE_UNAVAILABLE');failures++;
   blocked=!SOFT.has(code);const retryMs=blocked?null:Math.min(60000,15000*2**Math.min(2,failures-1));
   onResult?.({state:'error',error,code,retryMs,at:now()});if(!blocked)schedule(retryMs);
  }finally{if(r.timeout!==null)clearTimer(r.timeout);if(request===r)request=null;}
 }
 function cancel(){const r=request;request=null;if(r){if(r.timeout!==null)clearTimer(r.timeout);r.cancelDeadline?.();r.controller.abort();}}
 return{
  start(){if(!stopped)return;stopped=false;blocked=false;failures=0;schedule(Math.max(0,5000-(now()-lastStart)));},
  refresh(){if(stopped||hidden||request)return false;blocked=false;failures=0;nextAt=0;schedule(Math.max(0,5000-(now()-lastStart)));return true;},
  pause(){hidden=true;clear();cancel();},
  resume(){if(stopped)return;hidden=false;schedule(Math.max(0,5000-(now()-lastStart),nextAt-now()));},
  stop(){stopped=true;clear();cancel();},
  get state(){return{stopped,hidden,blocked,inFlight:request!==null};}
 };
}
