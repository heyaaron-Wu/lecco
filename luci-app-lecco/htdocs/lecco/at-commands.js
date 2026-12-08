// Only exact, separately reviewed wire commands can be sent by the terminal.
export const AT_COMMANDS=Object.freeze({
 cesq:'AT+CESQ',
 cereg:'AT+CEREG?',
 c5greg:'AT+C5GREG?',
 cgmr:'AT+CGMR',
 csq:'AT+CSQ',
 cgmi:'AT+CGMI',
 cgmm:'AT+CGMM',
 cfun:'AT+CFUN?',
 cpin:'AT+CPIN?',
 cops:'AT+COPS?',
});

const byWire=new Map(Object.entries(AT_COMMANDS).map(([id,wire])=>[wire,id]));
const configurationActions=new Set(['ATZ','AT&F','AT&W','ATH','ATO','AT+CGATT','AT+CGACT','AT+CMGD','AT+CMGS']);

export function classifyAT(input){
 if(typeof input!=='string'||input.length>80||/[^\x20-\x7e]|[;\\]/.test(input))return {kind:'INVALID'};
 const command=input.trim().toUpperCase();
 if(!/^AT(?:[+&][A-Z0-9]+|[A-Z0-9*#]*)(?:\?|=.*)?$/.test(command))return {kind:'INVALID'};
 const id=byWire.get(command);
 if(id)return {kind:'READ_ONLY',id,command};
 if(configurationActions.has(command)||/^AT(?:D[0-9*#A-D]+|[EVQ][01]|\+[A-Z0-9]+=(?!\?$).*)$/.test(command))
  return {kind:'CONFIGURATION'};
 return {kind:'UNKNOWN'};
}

const forbiddenFamilies=/SHELL|EXEC|SYSTEM|ADB|USB|DEBUGPORT|DIAG|FLASH|FOTA|RESET|SHUTDOWN|NVWRITE|REBOOT|DOWNLOAD/;
const restricted=new Set(['CMGS','CMGW','CMSS','CMGD','CUSD','CRSM','CSIM','CGLA','EGMR']);
const identityNames=new Set(['CCID','ICCID','QCCID','CIMI','CGSN','GSN','IMSI','IMEI']);

export function terminalCommand(input){
 if(typeof input!=='string'||input.length>80||/[^\x20-\x7e]/.test(input))return {kind:'INVALID'};
 const trimmed=input.trim(),known=byWire.get(trimmed.toUpperCase());
 if(known)return {kind:'READ_ONLY',id:known,command:AT_COMMANDS[known],remember:true};
 if(/^ATI?$/i.test(trimmed))return {kind:'UNKNOWN',command:trimmed.toUpperCase(),remember:true};
 const parts=/^(AT\+[A-Z][A-Z0-9_]{0,30})(.*)$/i.exec(trimmed);
 if(!parts)return /^[Aa][Tt][A-Za-z&]/.test(trimmed)?{kind:'RESTRICTED'}:{kind:'INVALID'};
 const prefix=parts[1].toUpperCase(),name=prefix.slice(3),args=parts[2];
 if(forbiddenFamilies.test(name)||restricted.has(name)||['CPIN','CFUN','CGSN'].includes(name)&&args.startsWith('=')&&args!=='=?')
  return {kind:'RESTRICTED'};
 if(!args||args==='?'||args==='=?')return {kind:'UNKNOWN',command:prefix+args,remember:!identityNames.has(name)};
 if(!args.startsWith('='))return {kind:'INVALID'};
 const atom='(?:[A-Za-z0-9._:+/-]+|"[A-Za-z0-9 ._:+/@-]*")';
 if(!new RegExp('^=(?:'+atom+')?(?:,(?:'+atom+')?)*$').test(args)||!/[A-Za-z0-9"]/.test(args.slice(1)))return {kind:'INVALID'};
 return {kind:'CONFIGURATION',command:prefix+args,remember:false};
}

