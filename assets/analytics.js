// Open World Ops: anonymous page-view counter. No cookies, no stored ID, no IP. Skips Do Not Track, localhost and bots.
(function(){var n=navigator,l=location,c=window.OWO_MEMBERS;
if(!c||n.doNotTrack==="1"||window.doNotTrack==="1"||/^(localhost|127\.|0\.0\.0\.0)/.test(l.hostname)||/bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(n.userAgent))return;
var q=new URLSearchParams(l.search),u=function(k){return q.get(k)||null};
fetch(c.supabaseUrl+"/rest/v1/rpc/log_page_view",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json",apikey:c.supabaseKey},
body:JSON.stringify({p_path:l.pathname,p_referrer:document.referrer||null,p_device:/Mobi|Android|iPhone|iPad/i.test(n.userAgent)?"mobile":"desktop",p_utm_source:u("utm_source"),p_utm_medium:u("utm_medium"),p_utm_campaign:u("utm_campaign")})}).catch(function(){});})();
