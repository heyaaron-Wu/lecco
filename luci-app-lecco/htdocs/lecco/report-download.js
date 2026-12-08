export function downloadReport(doc,name,text,mime='application/json'){
 const win=doc.defaultView;
 const url=win.URL.createObjectURL(new win.Blob([text],{type:mime+';charset=utf-8'}));
 const link=doc.createElement('a');
 link.href=url;link.download=name;link.hidden=true;
 doc.body.append(link);link.click();link.remove();
 win.setTimeout(()=>win.URL.revokeObjectURL(url),1500);
}
