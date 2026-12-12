import {createHash} from 'node:crypto';
import {isIP} from 'node:net';

const ORIGIN='https://www.unicareegy.com';
const HOST=new URL(ORIGIN).hostname;
const DESTINATION='info@unicareegy.com';
const TURNSTILE_ACTION='unicare-contact';
const TOPICS=new Set(['General enquiry','Website feedback','Partnership enquiry']);
const MAX_BODY=12000;
const WINDOW_MS=60_000;
const MAX_BUCKETS=1024;
const EMAIL=/^[^\s@<>(),:;"\\]+@[^\s@<>(),:;"\\]+\.[a-z]{2,}$/i;
const ADDRESS=/^[a-z0-9._+-]+@(?:[a-z0-9-]+\.)*unicareegy\.com$/i;
const senderIsUniCare=v=>ADDRESS.test(v)||ADDRESS.test(v.match(/^UniCare(?: Website)? <([^<>]+)>$/i)?.[1]??'');
const LINE_CONTROL=/[\x00-\x1f\x7f]/;
const MESSAGE_CONTROL=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const POSSIBLE_ID=/\b\d{14}\b|[٠-٩۰-۹]{14}/u;
const html=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow','x-content-type-options':'nosniff',...extra}});

export function contactReady(env,origin) {
  return env.VERCEL_ENV==='production' && origin===ORIGIN && env.UNICARE_CONTACT_LIVE==='1' &&
    Boolean(env.RESEND_API_KEY && env.UNICARE_TURNSTILE_SITE_KEY && env.UNICARE_TURNSTILE_SECRET_KEY &&
      senderIsUniCare(env.UNICARE_CONTACT_FROM??''));
}

function fields(body) {
  const keys=new Set(['name','email','topic','message','consent','website','token']);
  if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).some(k=>!keys.has(k)))return null;
  const take=k=>typeof body[k]==='string'?body[k].trim():'';
  const name=take('name'),email=take('email'),topic=take('topic'),message=take('message');
  if(!name || name.length>100 || LINE_CONTROL.test(name) || email.length>180 || !EMAIL.test(email) ||
      !TOPICS.has(topic) || message.length<10 || message.length>1600 || MESSAGE_CONTROL.test(message) ||
      POSSIBLE_ID.test(name+' '+message) || body.consent!==true) return null;
  return {name,email,topic,message};
}

export function contactEmailTemplate(d) {
  const rows=[['Name',d.name],['Reply email',d.email],['Topic',d.topic]];
  const text=['UniCare Egypt','New general website enquiry','',...rows.map(([k,v])=>k+': '+v),
    '',d.message,'','Sent from the UniCare general contact page. Do not use this inbox for medical records or emergencies.'].join('\n');
  const trs=rows.map(([k,v])=>'<tr><th scope="row" align="left" style="padding:10px 12px;border-bottom:1px solid #cee5f4;color:#315c77;font-size:13px">'+html(k)+'</th><td style="padding:10px 12px;border-bottom:1px solid #cee5f4;overflow-wrap:anywhere">'+html(v)+'</td></tr>').join('');
  const formatted='<!doctype html><html lang="en"><body style="margin:0;background:#f3faff;color:#102b46;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:white"><tr><td style="background:#102b46;color:white;padding:24px 28px"><strong style="font-size:24px">UniCare Egypt</strong><p style="color:#a9dcfa;margin:8px 0 0">Find care. Know your coverage.</p></td></tr><tr><td style="padding:28px"><h1 style="font-size:25px;margin:0 0 13px">New general website enquiry</h1><p style="line-height:1.5">A visitor sent this message from UniCare’s general contact form. Reply directly to respond.</p><table width="100%" cellpadding="0" cellspacing="0" style="background:#f3faff;border-collapse:collapse">'+trs+'</table><h2 style="font-size:17px;margin:24px 0 8px">Message</h2><p style="line-height:1.6;overflow-wrap:anywhere">'+html(d.message).replace(/\r?\n/g,'<br>')+'</p></td></tr><tr><td style="background:#d9effc;color:#102b46;padding:16px 28px;font-size:13px">General correspondence only. Do not use email for medical records or emergencies.</td></tr></table></td></tr></table></body></html>';
  return {text,html:formatted};
}

async function readJson(req) {
  if(Number(req.headers.get('content-length')||0)>MAX_BODY) return {large:true};
  if(!req.body)return {};
  const reader=req.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true});let total=0, body='';
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.length;
      if(total>MAX_BODY){await reader.cancel();return {large:true};}
      body+=decoder.decode(value,{stream:true});
    }
    body+=decoder.decode();
    return {body:JSON.parse(body)};
  } catch {return {};}
}

function rateLimiter() {
  const limits=new Map();
  return (req,now,platform)=>{
    // Vercel overwrites X-Forwarded-For at the edge. Else share a conservative bucket.
    const address=platform?(req.headers.get('x-forwarded-for')??'').split(',')[0].trim():'';
    const scoped=isIP(address)?createHash('sha256').update(address).digest('base64url'):'shared';
    if(limits.size>=MAX_BUCKETS){for(const [key,v] of limits)if(v.until<=now)limits.delete(key);}
    let row=limits.get(scoped);
    if(!row || row.until<=now) {
      if(limits.size>=MAX_BUCKETS&&!limits.has(scoped))return 60;
      limits.set(scoped,row={until:now+WINDOW_MS,count:0});
    }
    if(++row.count>6)return Math.max(1,Math.ceil((row.until-now)/1000));
    return 0;
  };
}

export function createContactHandler({fetcher=globalThis.fetch,clock=Date.now}={}) {
  const retryAfter=rateLimiter();
  return async function contactHandler(req,env=process.env){
    const origin=new URL(req.url).origin;
    const ready=contactReady(env,origin);
    if(req.method==='GET')return json(ready?{enabled:true,siteKey:env.UNICARE_TURNSTILE_SITE_KEY}:{enabled:false});
    if(req.method!=='POST')return json({error:'Method not allowed.'},405,{allow:'GET, POST'});
    if(origin!==ORIGIN || req.headers.get('origin')!==ORIGIN)return json({error:'Open the official UniCare contact page to send a message.'},403);
    if(!ready)return json({error:'Online enquiries are not enabled yet.'},503);
    if(!/^application\/json\s*(?:;|$)/i.test(req.headers.get('content-type')??''))return json({error:'Unsupported request.'},415);
    const max=retryAfter(req,clock(),env.VERCEL==='1');
    if(max)return json({error:'Too many attempts. Please wait a minute and try again.'},429,{'retry-after':String(max)});
    const {body,large}=await readJson(req);
    if(large)return json({error:'Message is too long.'},413);
    const d=fields(body);
    if(!d)return json({error:'Check the required fields and message length. Do not include ID numbers or medical information.'},400);
    const verification=typeof body.token==='string'?body.token.trim():'';
    if(!verification || verification.length>2048 || body.website)return json({error:'Complete the verification and try again.'},400);
    try {
      const proof=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
        method:'POST',body:new URLSearchParams({secret:env.UNICARE_TURNSTILE_SECRET_KEY,response:verification}),
        signal:AbortSignal.timeout(7000)});
      if(!proof.ok)return json({error:'Verification is temporarily unavailable.'},502);
      const v=await proof.json();
      if(v.success!==true || v.hostname!==HOST || v.action!==TURNSTILE_ACTION)return json({error:'Verification expired or failed. Please try again.'},400);
      const email=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{
        Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json',
        'Idempotency-Key':'unicare-contact-'+createHash('sha256').update(verification).digest('hex'),
      },body:JSON.stringify({from:env.UNICARE_CONTACT_FROM,to:[DESTINATION],reply_to:d.email,
        subject:'New UniCare website enquiry',...contactEmailTemplate(d)}),signal:AbortSignal.timeout(9000)});
      if(!email.ok)return json({error:'The mail service could not accept this enquiry. Please try later.'},502);
      const accepted=await email.json();
      if(typeof accepted.id!=='string' || !accepted.id)return json({error:'The mail service did not confirm acceptance.'},502);
      return json({accepted:true},202);
    }catch{
      // Do not log form fields, verification tokens or provider payloads.
      return json({error:'Could not confirm acceptance. Please try again later.'},502);
    }
  };
}
export const contactHandler=createContactHandler();
