'use strict';
// A product-only switch, not a network/service controller. No shell execution.
const PATH='/etc/lecco/dashboard.disabled', TEMP='/etc/lecco/dashboard.disabled.new';
export function create_control(fs) {
 function parent_ok(){let d=fs.lstat('/etc/lecco');return d?.type=='directory' && d.uid==0 && d.gid==0 && (d.mode&0o7777)==0o700;}
 function marker(){let names=fs.lsdir('/etc/lecco');if(type(names)!='array' || index(names,'dashboard.disabled.new')>=0)die('STATE');if(index(names,'dashboard.disabled')<0)return null;let s=fs.lstat(PATH);if(!s || s.type!='file' || s.uid!=0 || s.gid!=0 || s.nlink!=1 || (s.mode&0o7777)!=0o600 || s.size!=2)die('STATE');return s;}
 function enabled(){try{if(!parent_ok())return false;return marker()==null;}catch(e){return false;}}
 function status(){try{if(!parent_ok())die('STATE');let m=marker();return {schema:'LECCO-CONTROL-1',enabled:m==null,state:m==null?'ENABLED':'DISABLED',url:'/lecco/',scope:'dashboard-data-only'};}catch(e){return {schema:'LECCO-CONTROL-1',error:{code:'STATE'}};}}
 function set_enabled(value){
  if(type(value)!='bool' || !parent_ok())return {schema:'LECCO-CONTROL-1',error:{code:'STATE'}};
  let f=null,step='STATE';
  try{
   let m=marker();
   if(value){if(m && !fs.unlink(PATH))die('STATE');}
   else if(!m){
    if(fs.lstat(TEMP))die('STATE');
    step='STATE_OPEN';f=fs.open(TEMP,'wx',0o600);if(!f)die('STATE');
    step='STATE_MODE';if(!fs.chmod(TEMP,0o600))die('STATE');
    step='STATE_WRITE';if(f.write('1\n')!=2)die('STATE');
    // close() flushes the buffered stream; 23.05's old file resource does not
    // necessarily expose the newer flush() method. This is not fsync proof.
    step='STATE_CLOSE';if(!f.close())die('STATE');f=null;
    step='STATE_RENAME';if(!fs.rename(TEMP,PATH))die('STATE');
   }
   return status();
  }catch(e){if(f)f.close();return {schema:'LECCO-CONTROL-1',error:{code:step}};}
 }
 return {enabled,status,set_enabled};
};
