'use strict';
import * as fs from 'fs';
const L=196608;
export const RUN='/var/run/lecco-precision';
export const DISK='/etc/lecco-precision';
export function root_dir(path,create) {
 let s=fs.lstat(path);
 if(!s&&create){fs.mkdir(path,0o700);s=fs.lstat(path);}
 if(!s)return false;
 if(s.type!='directory'||s.uid!=0||s.gid!=0||(s.mode&0o7777)!=0o700)die('STORAGE');
 return true;
};
function safe(s,limit){return s?.type=='file'&&s.uid==0&&s.gid==0&&s.nlink==1&&(s.mode&0o7777)==0o600&&s.size<=limit;}
export function read_json(dir,name,limit) {
 limit=limit??L;
 if(!root_dir(dir,false))return null;
 const path=dir+'/'+name,s=fs.lstat(path);
 if(!s)return null;
 if(!safe(s,limit))die('STORAGE');
 let raw=fs.readfile(path,limit+1),value;
 if(type(raw)!='string'||length(raw)>limit)die('STORAGE');
 try{value=json(raw);}catch(e){die('STORAGE');}
 if(type(value)!='object')die('STORAGE');
 return value;
};
export function get_lock(dir,name){
 if(!root_dir(dir,true))die('STORAGE');
 const path=dir+'/'+name,s=fs.lstat(path);
 if(s&&!safe(s,0))die('STORAGE');
 let f=fs.open(path,s?'r+':'wx+',0o600);
 if(!f&&!s&&safe(fs.lstat(path),0))f=fs.open(path,'r+');
 if(!f)die('STORAGE');
 let held=fs.stat('/proc/self/fd/'+f.fileno()),after=fs.lstat(path);
 if(!safe(after,0)||held?.inode!=after.inode||held?.dev?.major!=after.dev?.major||held?.dev?.minor!=after.dev?.minor){f.close();die('STORAGE');}
 if(!f.lock('xn')){f.close();return null;}
 return f;
};
export function write_runtime(name,value) {
 if(!root_dir(RUN,true))die('STORAGE');
 const path=RUN+'/'+name,tmp=path+'.new',st=fs.lstat(tmp),raw=sprintf('%J',value);
 if(length(raw)>L||(st&&!safe(st,L)))die('STORAGE');
 if(st&&!fs.unlink(tmp))die('STORAGE');
 let f=fs.open(tmp,'wx',0o600);
 if(!f)die('STORAGE');
 let written=f.write(raw),closed=f.close();
 if(written!=length(raw)||!closed||!fs.rename(tmp,path))die('STORAGE');
};
export function write_persistent(kind,value) {
 if(index(['history','quality','quality-settings','event-history-v1-backup'],kind)<0)die('STORAGE');
 if(!root_dir(DISK,true))die('STORAGE');
 let raw=sprintf('%J',value);
 if(length(raw)>L)die('STORAGE');
 const pipe=fs.popen('/usr/bin/lua /usr/share/lecco/precision-write-quality.lua '+kind,'w');
 if(!pipe)die('STORAGE');
 let count=pipe.write(raw),rc=pipe.close();
 if(count!=length(raw)||rc!=0)die('STORAGE');
};
