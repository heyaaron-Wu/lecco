'use strict';

const LOCK_PATH='/tmp/lecco-proxy-control-11.flock';

function fail(){die('STATE');}
function valid(s){return s?.type=='file'&&s.uid==0&&s.gid==0&&s.nlink==1&&(s.mode&0o7777)==0o600&&s.size==0;}

// Acquire the one OS-level transaction lock. The descriptor deliberately has
// no CLOEXEC flag: a fixed fs.popen() child inherits the flock and keeps it
// held if the parent CGI is killed after dispatch. Release is close-only.
export function acquire_control_lock(fs){
 let before=fs.lstat(LOCK_PATH);
 if(before&&!valid(before))fail();
 let fd=fs.open(LOCK_PATH,before?'r+':'wx+',0o600);
 if(!fd&&!before){let appeared=fs.lstat(LOCK_PATH);if(valid(appeared))fd=fs.open(LOCK_PATH,'r+');}
 if(!fd)fail();
 let own=fs.lstat(LOCK_PATH);
 if(!valid(own)){fd.close();fail();}
 let held=fs.stat('/proc/self/fd/'+fd.fileno());
 if(!held||held.type!='file'||held.inode!=own.inode||held.dev?.major!=own.dev?.major||held.dev?.minor!=own.dev?.minor){fd.close();fail();}
 let locked=fd.lock('xn');
 if(!locked){let e=fs.error();fd.close();if(e=='Resource temporarily unavailable'||e=='Operation would block')return null;fail();}
 let after=fs.lstat(LOCK_PATH);
 if(!valid(after)||after.inode!=own.inode||after.dev?.major!=own.dev?.major||after.dev?.minor!=own.dev?.minor){fd.close();fail();}
 return function(){if(fd){let closed=fd.close();fd=null;if(!closed)fail();}};
};

export const control_lock_path=LOCK_PATH;
