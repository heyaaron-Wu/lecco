'use strict';
import * as fs from 'fs';
import {get_lock,root_dir,RUN,DISK} from 'lecco.precision-store';
import {validate_offline} from 'lecco.maintenance-backup';

const sections={history:[DISK,'history.json','observer-writer.lock'],
 eventArchive:[DISK,'event-history-v1-backup.json','observer-writer.lock'],
 qualityHistory:[DISK,'quality.json','quality-writer.lock'],
 ledger:['/etc/lecco-usage','ledger.0','collector.lock']};
function run() {
 const status=fs.readfile('/proc/self/status',8192);
 if(!match(status??'',/(^|\n)Uid:[ \t]+0[ \t]+0[ \t]+0[ \t]+0\n/))die('PERMISSION');
 const action=ARGV[0],section=ARGV[1],target=sections[section];
 if(length(ARGV)!=2||index(['check','apply'],action)<0||!target)die('USAGE');
 const input=fs.open('/dev/stdin','r');
 if(!input)die('READ_ERROR');
 const raw=input.read(2097153);input.close();
 if(type(raw)!='string'||length(raw)>2097152)die('SCHEMA');
 const packet=json(raw);
 if(packet?.format!='LECCO-MAINTENANCE-BACKUP-1'||packet.version!=1||
  type(packet.sections)!='object'||!packet.sections[section])die('SCHEMA');
 const payload=validate_offline(section,packet.sections[section]);
 const dir=target[0],name=target[1],runDir=section=='ledger'?'/var/run/lecco-usage':RUN;
 if(root_dir(dir,false)&&(fs.lstat(dir+'/'+name)||section=='ledger'&&fs.lstat(dir+'/ledger.1')))die('CONFLICT');
 if(action=='check')return {status:'READY',section,bytes:length(payload),policy:'EMPTY_DESTINATION_ONLY'};
 const lock=get_lock(runDir,target[2]);
 if(!lock)die('BUSY');
 let written;
 try{
  if(!root_dir(dir,true)||fs.lstat(dir+'/'+name)||section=='ledger'&&fs.lstat(dir+'/ledger.1'))die('CONFLICT');
  const pipe=fs.popen('/usr/bin/lua /usr/share/lecco/maintenance-restore.lua '+section,'w');
  if(!pipe)die('STORAGE');
  written=pipe.write(payload);
  const rc=pipe.close();
  if(written!=length(payload)||rc!=0)die('STORAGE');
 }catch(e){lock.close();die(''+e);}
 lock.close();
 return {status:'RESTORED',section,bytes:written};
}
try{print(sprintf('%J',run()),'\n');}catch(e){print(sprintf('%J',{status:'REJECTED',code:''+e}),'\n');exit(1);}
