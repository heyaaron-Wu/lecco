export const managementHome = 'https://192.0.2.1/lecco/';
export const isHttpDashboard = globalThis.location?.protocol === 'http:';

export function managementLink(doc, view, text = '通过 HTTPS 打开') {
 const link=doc.createElement('a');
 link.href=managementHome+(view?'#'+view:'');
 link.textContent=text;
 return link;
}
