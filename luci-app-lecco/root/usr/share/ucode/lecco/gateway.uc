 'use strict';
// Exact existing LAN binding, deliberately not arbitrary RFC1918/forwarded IPs.
function same_lan_get(e) {
 if(e.REQUEST_METHOD != 'GET' || (e.QUERY_STRING ?? '') != '' ||
    (e.PATH_INFO ?? '') != '' || (e.CONTENT_LENGTH ?? '0') != '0') return false;
 if(e.SERVER_ADDR != '192.0.2.1' || !match(e.REMOTE_ADDR ?? '', /^192\.0\.2\.([1-9]|[1-9][0-9]|1[0-9][0-9]|2[0-4][0-9]|25[0-4])$/)) return false;
 if(e.HTTP_SEC_FETCH_SITE && index(['same-origin','none'],e.HTTP_SEC_FETCH_SITE)<0) return false;
 if(e.HTTP_FORWARDED || e.HTTP_X_FORWARDED_FOR || e.HTTP_X_FORWARDED_HOST) return false;
 return true;
};

export function allowed(e) {
 return e.HTTPS=='on' && e.SERVER_PORT=='443' && same_lan_get(e) &&
  index(['192.0.2.1','192.0.2.1:443'],e.HTTP_HOST)>=0 &&
  (!e.HTTP_ORIGIN || e.HTTP_ORIGIN=='https://192.0.2.1');
};

// Only public dashboard handlers opt in. Control and raw proxy routes keep
// their original HTTPS contract. The peer is taken from the socket, never a header.
export function public_dashboard(e) {
 if(allowed(e)) return 'https';
 if((e.HTTPS??'')!='' && e.HTTPS!='off') return null;
 if(e.SERVER_PORT!='80' || !same_lan_get(e) || e.HTTP_AUTHORIZATION || e.HTTP_X_FORWARDED_PROTO ||
  e.HTTP_X_FORWARDED_PORT || e.HTTP_X_REAL_IP ||
  index(['192.0.2.1','192.0.2.1:80'],e.HTTP_HOST)<0 ||
  (e.HTTP_ORIGIN && e.HTTP_ORIGIN!='http://192.0.2.1')) return null;
 return 'http';
};

// Only the two fixed telemetry CGI routes accept this bounded public cursor.
// It is a sample timestamp, never a SID, secret, URL or upstream path.
export function telemetry_request(e, dashboard) {
 const q=e.QUERY_STRING??''; let after=null;
 if(q!='') { let m=match(q,/^after_sample=(0|[1-9][0-9]{0,12})$/); if(!m||+m[1]>1000000000000)return null; after=+m[1]; }
 const gate={...e,QUERY_STRING:''};
 if(dashboard ? !public_dashboard(gate) : !allowed(gate))return null;
 return {afterSample:after};
};
