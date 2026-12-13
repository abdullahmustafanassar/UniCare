import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {renderUniCareEmail} from './email-brand.mjs';

const ORIGIN='https://www.unicareegy.com';
const HOST=new URL(ORIGIN).hostname;
const DESTINATION='info@unicareegy.com';
// Do not send a mailbox notification from that same mailbox address. Visitors
// still get their receipt from the configured customer-facing UniCare address.
const INQUIRY_FROM='UniCare Website <enquiries@unicareegy.com>';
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
  const body='<p style="margin:0 0 15px;line-height:1.6;color:#315c77">Reply directly to this email to contact the visitor.</p><table width="100%" cellpadding="0" cellspacing="0" style="background:#eff8fe;border-collapse:collapse">'+trs+'</table><h2 style="font-size:17px;margin:22px 0 8px">Message</h2><p style="line-height:1.6;overflow-wrap:anywhere;margin:0 0 18px">'+html(d.message).replace(/\r?\n/g,'<br>')+'</p><p style="font-size:12px;line-height:1.5;color:#526c81">General correspondence only. Do not use email for medical records or emergencies.</p>';
  return {text,html:renderUniCareEmail({eyebrow:'Website enquiries',title:'New website enquiry',preview:'A visitor contacted UniCare Egypt through the website.',body})};
}

export function customerConfirmationTemplate(){
  const title='We received your enquiry';
  const thanks='Thank you for contacting UniCare Egypt. Our team will review your enquiry and reply if a response is needed.';
  const note='This automatic message confirms receipt only. It is not an appointment confirmation, medical advice, or an emergency service.';
  const body='<p style="margin:0 0 18px;color:#315c77;line-height:1.65">'+thanks+'</p><p style="margin:0 0 18px;padding:13px;border:1px solid #d7e8f2;background:#eff8fe;color:#315c77;font-size:13px;line-height:1.55">'+note+'</p><p style="margin:0;color:#526c81;font-size:12px;line-height:1.55">If you did not submit an enquiry, you can ignore this email.</p>';
  return {text:['UniCare Egypt',title,'',thanks,'',note,'','If you did not submit an enquiry, you can ignore this email.'].join('\n'),html:renderUniCareEmail({eyebrow:'Enquiry confirmation',title,preview:'UniCare Egypt received your website enquiry.',body})};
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

function rateLimiter(max=6,window=WINDOW_MS) {
  const limits=new Map();
  return (identifier,now)=>{
    const scoped=identifier?createHash('sha256').update(identifier).digest('base64url'):'shared';
    if(limits.size>=MAX_BUCKETS){for(const [key,v] of limits)if(v.until<=now)limits.delete(key);}
    let row=limits.get(scoped);
    if(!row || row.until<=now) {
      if(limits.size>=MAX_BUCKETS&&!limits.has(scoped))return Math.ceil(window/1000);
      limits.set(scoped,row={until:now+window,count:0});
    }
    if(++row.count>max)return Math.max(1,Math.ceil((row.until-now)/1000));
    return 0;
  };
}

export function createContactHandler({fetcher=globalThis.fetch,clock=Date.now}={}) {
  const retryAfter=rateLimiter(),receiptLimit=rateLimiter(3,15*WINDOW_MS);
  const postMail=async (apiKey,key,message,timeout=9000)=>{
    try {
      const email=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{
        Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':key
      },body:JSON.stringify(message),signal:AbortSignal.timeout(timeout)});
      if(!email.ok)return false;
      const data=await email.json();
      return typeof data.id==='string'&&Boolean(data.id);
    } catch { return false; }
  };
  return async function contactHandler(req,env=process.env){
    const origin=new URL(req.url).origin;
    const ready=contactReady(env,origin);
    if(req.method==='GET')return json(ready?{enabled:true,siteKey:env.UNICARE_TURNSTILE_SITE_KEY}:{enabled:false});
    if(req.method!=='POST')return json({error:'Method not allowed.'},405,{allow:'GET, POST'});
    if(origin!==ORIGIN || req.headers.get('origin')!==ORIGIN)return json({error:'Open the official UniCare contact page to send a message.'},403);
    if(!ready)return json({error:'Online enquiries are not enabled yet.'},503);
    if(!/^application\/json\s*(?:;|$)/i.test(req.headers.get('content-type')??''))return json({error:'Unsupported request.'},415);
    // Vercel overwrites X-Forwarded-For at the edge. Share a conservative bucket otherwise.
    const ip=env.VERCEL==='1'?(req.headers.get('x-forwarded-for')??'').split(',')[0].trim():'';
    const now=clock(),max=retryAfter(isIP(ip)?ip:null,now);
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
      const idempotency='unicare-contact-'+createHash('sha256').update(verification).digest('hex');
      const accepted=await postMail(env.RESEND_API_KEY,idempotency,{from:INQUIRY_FROM,to:[DESTINATION],reply_to:d.email,
        subject:'New UniCare website enquiry',...contactEmailTemplate(d)});
      if(!accepted)return json({error:'Could not confirm that the mail service accepted this enquiry. Please try later.'},502);
      // The customer gets only a fixed transactional receipt, never visitor-controlled copy.
      // An unsuccessful receipt must not cause visitors to retransmit the original enquiry.
      const confirmationAccepted=!receiptLimit(d.email.toLowerCase(),now)&&await postMail(env.RESEND_API_KEY,idempotency+'-confirmation',{
        from:env.UNICARE_CONTACT_FROM,to:[d.email],reply_to:DESTINATION,subject:'UniCare received your enquiry',...customerConfirmationTemplate()
      },4500);
      return json({accepted:true,confirmationAccepted},202);
    }catch{
      // Do not log form fields, verification tokens or provider payloads.
      return json({error:'Could not confirm acceptance. Please try again later.'},502);
    }
  };
}
export const contactHandler=createContactHandler();
