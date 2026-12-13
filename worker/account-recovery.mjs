const recoveryOrigin='https://www.unicareegy.com';
const recoveryFrom='UniCare <info@unicareegy.com>';
const recoveryExpiry=10*60_000, recoveryWindow=15*60_000, recoveryAttempts=5;
const recoveryAnswer='If the details match a verified recovery email, a verification code will arrive shortly.';
const recoveryInvalid='That code is invalid or expired. Request a new one if needed.';
const recoveryHeaders={'cache-control':'no-store','x-robots-tag':'noindex, nofollow','x-content-type-options':'nosniff'};
const recoveryJson=(data,status=200)=>Response.json(data,{status,headers:recoveryHeaders});
const recoveryError=(message,status=400)=>recoveryJson({error:message},status);
const recoveryEncoder=new TextEncoder();
const recoveryAddress=value=>{
 const s=typeof value==='string'?value.trim().toLowerCase():'';
 return s.length<=180&&/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(s)&&!s.startsWith('.')&&!s.includes('..')&&!s.includes('.@')?s:'';
};
const recoverySharedAccounts=new Set(['demo-admin','demo-insurance','demo-patient','demo-doctor']);
const recoverySelfManaged=actor=>Boolean(actor&&['patient','doctor'].includes(actor.role)&&actor.id===actor.username&&/^demo-[a-z][a-z0-9-]{2,30}$/.test(actor.id)&&!recoverySharedAccounts.has(actor.id));
const recoverySelfSql="a.role IN ('patient','doctor') AND a.id=a.username AND a.id NOT IN ('demo-admin','demo-insurance','demo-patient','demo-doctor')";
const recoveryPassword=value=>typeof value==='string'&&value.length>=16&&value.length<=100&&value===value.trim()&&!/[\x00-\x1f\x7f]/.test(value);
const recoveryId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value);
const recoveryHmac=async (key,value)=>{
 const h=await crypto.subtle.sign('HMAC',key,recoveryEncoder.encode(JSON.stringify(value)));
 return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('');
};
function recoveryRandomCode(){
 const n=new Uint32Array(1);
 do {crypto.getRandomValues(n);}while(n[0]>=4_200_000_000);
 return String(n[0]%100_000_000).padStart(8,'0');
}
export function recoveryEmailTemplate(purpose,code){
 if(!/^\d{8}$/.test(code))throw Error('Invalid verification code template input.');
 const enrollment=purpose==='enroll',action=enrollment?'Verify your recovery email':'Reset your UniCare password';
 const first=enrollment?'Confirm this email can be used to recover your UniCare account.':'Enter this code on the UniCare password reset page.';
 const text=['UniCare Egypt',action,first,'',code,'','The code expires in 10 minutes and can be used once. Do not share it with anyone.','If you didn’t request this, you can ignore this email.'].join('\n');
 const html='<!doctype html><html lang="en"><body style="margin:0;background:#eff8fe;color:#102b46;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:white;border-radius:16px;overflow:hidden"><tr><td style="background:#102b46;padding:23px 30px;color:#a9dcfa"><strong style="color:white;font-size:23px">UniCare Egypt</strong><p style="margin:7px 0 0;font-size:13px;letter-spacing:1px">ACCOUNT SECURITY</p></td></tr><tr><td style="padding:30px"><h1 style="margin:0 0 11px;font-size:26px;color:#102b46">'+action+'</h1><p style="margin:0;color:#315c77;line-height:1.6">'+first+'</p><p style="margin:24px 0;background:#e2f4ff;padding:18px;text-align:center;font-family:monospace;font-size:27px;font-weight:bold;letter-spacing:4px;color:#102b46">'+code+'</p><p style="line-height:1.6;color:#315c77">The code expires in <strong>10 minutes</strong> and can only be used once. Do not share it with anyone.</p></td></tr><tr><td style="padding:19px 30px;background:#d9effc;font-size:13px;color:#102b46">If you didn’t request this, you can ignore this email.</td></tr></table></td></tr></table></body></html>';
 return {subject:action,text,html};
}

export function createRecoveryHandler({fetcher=globalThis.fetch,clock=Date.now,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 async function send(config,id,email,purpose,code){
  try{
   const result=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{
    authorization:'Bearer '+config.apiKey,'content-type':'application/json','idempotency-key':'unicare-recovery-'+id},
    body:JSON.stringify({from:recoveryFrom,to:[email],...recoveryEmailTemplate(purpose,code)}),signal:AbortSignal.timeout(3000)});
   return result.ok&&typeof (await result.json()).id==='string';
  }catch{return false;}
 }
 async function limit(db,key,scope,value,now,max){
  const digest=await recoveryHmac(key,['limit',scope,value]),bucket=Math.floor(now/recoveryWindow);
  const row=await db.prepare('INSERT INTO recovery_limits(digest,bucket,hits) VALUES (?,?,1) ON CONFLICT(digest,bucket) DO UPDATE SET hits=min(hits+1,?) RETURNING hits').bind(digest,bucket,max+1).first();
  return row.hits<=max;
 }
 async function issue(db,key,config,{id,account,email,purpose,now}){
  const code=recoveryRandomCode(),digest=await recoveryHmac(key,['code',purpose,id,code]);
  const query=db.prepare('INSERT INTO recovery_challenges(id,account_id,address,password_salt,purpose,digest,expires) VALUES (?,?,?,?,?,?,?)').bind(id,account.id,email,account.salt,purpose,digest,now+recoveryExpiry);
  if(purpose==='enroll')await db.batch([
   db.prepare("DELETE FROM recovery_challenges WHERE account_id=? AND purpose='enroll'").bind(account.id),query]);
  else await query.run();
  const sent=await send(config,id,email,purpose,code);
  if(!sent)await db.prepare('DELETE FROM recovery_challenges WHERE id=?').bind(id).run();
  return sent;
 }
 return async function recoveryHandler(req,{db,actor,hashPassword,production,config}){
  const origin=new URL(req.url).origin;
  const ready=production===true&&origin===recoveryOrigin&&config?.enabled==='1'&&
    typeof config?.secret==='string'&&config.secret.length>=32&&Boolean(config.apiKey);
  if(req.method==='GET'){
   const eligible=ready&&recoverySelfManaged(actor);
   const verified=eligible?Boolean(await db.prepare('SELECT account_id FROM recovery_emails WHERE account_id=?').bind(actor.id).first()):false;
   return recoveryJson({enabled:ready,eligible,verified});
  }
  if(req.method!=='POST'||req.headers.get('origin')!==origin)return recoveryError('Open the official UniCare website to continue.',403);
  if(!ready)return recoveryError('Email recovery is not available yet.',503);
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??''))return recoveryError('Unsupported request.',415);
  if(Number(req.headers.get('content-length')??0)>2500)return recoveryError('Request is too large.',413);
  let body;
  try{
   const input=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let count=0,raw='';
   while(true){const {value,done}=await input.read();if(done)break;count+=value.byteLength;if(count>2500){await input.cancel();return recoveryError('Request is too large.',413);}raw+=decoder.decode(value,{stream:true});}
   body=JSON.parse(raw+decoder.decode());
  }catch{return recoveryError('Check the information and try again.');}
  const action=body?.action,purpose=typeof action==='string'&&action.startsWith('enroll-')?'enroll':'reset';
  if(!['enroll-start','enroll-confirm','reset-start','reset-confirm'].includes(action))return recoveryError('Unknown recovery action.');
  if(purpose==='enroll'&&!actor)return recoveryError('Sign in to update your recovery email.',401);
  if(purpose==='enroll'&&!recoverySelfManaged(actor))return recoveryError('This demo account does not support email recovery.',403);
  const now=clock(),key=await crypto.subtle.importKey('raw',recoveryEncoder.encode(config.secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const address=config.trustProxy?(req.headers.get('x-forwarded-for')??'').split(',')[0].trim().slice(0,64):'';
  const ip=address&&/^[0-9a-f:.]+$/i.test(address)?address:'shared';
  if(!await limit(db,key,'ip',ip,now,48))return recoveryError('Too many attempts. Try again later.',429);
  // Bounded retention for handoff secrets and abuse counters. Never log addresses or codes.
  await db.batch([
   db.prepare('DELETE FROM recovery_challenges WHERE expires<=?').bind(now),
   db.prepare('DELETE FROM recovery_limits WHERE bucket<?').bind(Math.floor(now/recoveryWindow)-1)]);
  if(action.endsWith('-start')){
   const email=recoveryAddress(body.email);
   if(!email)return recoveryError('Enter a valid email address.');
   const id=crypto.randomUUID();
   if(purpose==='enroll'){
    if(!await limit(db,key,'enroll-account',actor.id,now,5))return recoveryError('Too many attempts. Try again later.',429);
    if(!recoveryPassword(body.password)||await hashPassword(body.password,actor.salt)!==actor.secret)return recoveryError('Enter your current UniCare password.',403);
    if(!await limit(db,key,'send-email',email,now,4))return recoveryError('Too many code requests. Try again later.',429);
    if(!await issue(db,key,config,{id,account:actor,email,purpose,now}))return recoveryError('Could not confirm mail acceptance. Please try again later.',502);
    return recoveryJson({challenge:id,message:'Enter the code sent to the email you supplied.'},202);
   }
   const alias=typeof body.alias==='string'?body.alias.trim().toLowerCase().slice(0,64):'';
   // Pad known, unknown, and throttled aliases equally; provider gets less time than the padding.
   const padded=delay(3300);
   try{
    if(/^[a-z0-9-]{3,64}$/.test(alias)&&await limit(db,key,'reset-alias',alias,now,4)){
     const account=await db.prepare('SELECT a.id,a.salt FROM accounts a JOIN recovery_emails e ON e.account_id=a.id WHERE a.username=? AND e.address=? AND a.active=1 AND '+recoverySelfSql).bind(alias,email).first();
     if(account&&await limit(db,key,'send-email',email,now,4))await issue(db,key,config,{id,account,email,purpose,now});
    }
   }finally{await padded;}
   return recoveryJson({challenge:id,message:recoveryAnswer},202);
  }
  if(!recoveryId(body.challenge)||typeof body.code!=='string'||!/^\d{8}$/.test(body.code))return recoveryError(recoveryInvalid);
  if(purpose==='reset'&&!recoveryPassword(body.password))return recoveryError('Choose a new password of 16 to 100 characters.');
  const claim=crypto.randomUUID(),digest=await recoveryHmac(key,['code',purpose,body.challenge,body.code]);
  const eligibility="EXISTS(SELECT 1 FROM accounts a WHERE a.id=recovery_challenges.account_id AND a.salt=recovery_challenges.password_salt AND a.active=1 AND "+recoverySelfSql+")";
  const check='UPDATE recovery_challenges SET attempts=attempts+1, consumed=CASE WHEN digest=? THEN ? ELSE NULL END WHERE id=? AND purpose=? AND consumed IS NULL AND expires>? AND attempts<? AND '+eligibility;
  const statements=[];
  if(purpose==='enroll'){
   statements.push(db.prepare(check+' AND account_id=?').bind(digest,claim,body.challenge,purpose,now,recoveryAttempts,actor.id),
    db.prepare('INSERT INTO recovery_emails(account_id,address,verified_at) SELECT account_id,address,? FROM recovery_challenges WHERE id=? AND consumed=? ON CONFLICT(account_id) DO UPDATE SET address=excluded.address,verified_at=excluded.verified_at').bind(now,body.challenge,claim));
  }else{
   // Compare against the currently verified address, and retire all sessions in the same write transaction.
   const salt=crypto.randomUUID(),secret=await hashPassword(body.password,salt);
   statements.push(db.prepare(check+' AND EXISTS(SELECT 1 FROM recovery_emails e WHERE e.account_id=recovery_challenges.account_id AND e.address=recovery_challenges.address)').bind(digest,claim,body.challenge,purpose,now,recoveryAttempts),
    db.prepare('UPDATE accounts SET salt=?,secret=? WHERE id=(SELECT account_id FROM recovery_challenges WHERE id=? AND consumed=?)').bind(salt,secret,body.challenge,claim),
    db.prepare('DELETE FROM sessions WHERE account_id=(SELECT account_id FROM recovery_challenges WHERE id=? AND consumed=?)').bind(body.challenge,claim));
  }
  const results=await db.batch(statements);
  return Number(results[1]?.meta?.changes)===1?recoveryJson({ok:true}):recoveryError(recoveryInvalid);
 };
}
export const handleAccountRecovery=createRecoveryHandler();
