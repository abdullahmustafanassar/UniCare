/* Private profile documents. Production requires the canonical host and a metered, private storage binding. */
import {profileMediaUploadType} from './profile-upload-type.mjs';
export const profileFileEnabled=(req,env)=>{
 const u=new URL(req.url);
 if(env.PRODUCTION===true)return env.PROFILE_FILES_LIVE===true&&!!env.PROFILE_FILES_BUCKET&&u.origin==='https://www.unicareegy.com';
 return env.PRODUCTION!==true&&env.PROFILE_FILES_PREVIEW===true&&!!env.PROFILE_FILES_BUCKET&&
  ['localhost','127.0.0.1','[::1]'].includes(u.hostname);
};
const pfKinds=new Set(['report','lab','identity','credential','other']);
const pfUuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const pfVisit=/^[A-Za-z0-9_-]{1,64}$/;
// Fixed synthetic-preview policy. This is not a patient-record retention rule.
const pfFixtureAge=86400000,pfCleanupBatch=25,pfRetryDelay=300000;
const pfCutoff=ms=>new Date(ms-pfFixtureAge).toISOString();
const pfCutoffSql=" AND json_extract(data,'$.created')>?";
const pfExpiredSql=" AND json_type(data,'$.created')='text' AND json_extract(data,'$.created')<=?";
const pfNotDeleted=" AND json_extract(data,'$.deletion') IS NULL";
const pfKindSql="kind='profile-file'";
// Keep pending deletions in the owner's count until cleanup is confirmed.
const pfOwnerCap=50;
const pfOwnerDocumentCount="SELECT count(*) AS n FROM records WHERE "+pfKindSql+" AND json_extract(data,'$.owner')=? AND coalesce(json_extract(data,'$.deletion'),'')<>'purged'";

const pfHeaders={'cross-origin-resource-policy':'same-origin','cache-control':'private, no-store','x-robots-tag':'noindex, nofollow','x-content-type-options':'nosniff'};
const pfJson=(data,status=200)=>Response.json(data,{status,headers:pfHeaders});
const pfFail=(message,status=400)=>{throw Object.assign(new Error(message),{code:status});};
const pfText=new TextEncoder();
const pfDigest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
async function pfReadDownload(body,max){
 if(body instanceof Uint8Array)return body.length<=max?body:null;
 const reader=body?.getReader?.();if(!reader)return null;
 const bytes=new Uint8Array(max);let width=0;
 try{while(true){
  const {done,value}=await reader.read();if(done)break;
  if(width+value.length>max){await reader.cancel();return null;}
  bytes.set(value,width);width+=value.length;
 }}finally{reader.releaseLock();}
 return bytes.subarray(0,width);
}
function pfSample(){
 const stream='BT /F1 18 Tf 40 110 Td (UniCare synthetic upload fixture) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
 let pdf='%PDF-1.4\n';const offsets=[];
 objects.forEach((x,i)=>{offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+x+'\nendobj\n';});
 const at=pdf.length;
 return pdf+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+at+'\n%%EOF\n';
}
const pfFixture=pfSample(),pfEncoded=btoa(pfFixture);
// Staff are scoped to the specific visit, current provider affiliation, and an explicit patient grant.
const pfVisitSql=`SELECT b.id,b.patient,b.state,
 json_extract(b.data,'$.doctor') AS doctor,
 json_extract(b.data,'$.facility') AS facility,
 json_extract(d.data,'$.account') AS clinician
 FROM bookings b JOIN accounts p ON b.patient=p.id AND p.role='patient' AND p.active=1
 JOIN records d ON d.kind='doctor' AND d.id=json_extract(b.data,'$.doctor') AND json_extract(d.data,'$.active')=1
 JOIN records f ON f.kind='facility' AND f.id=json_extract(b.data,'$.facility') AND json_extract(f.data,'$.active')=1
 WHERE b.state='Attended' AND b.id NOT GLOB 'qa-live-*' AND b.patient NOT GLOB 'qa-live-*'`;
const pfGrantId=(visit,role)=>visit+'-'+role;
const pfGrant=(db,visit,role)=>db.prepare("SELECT data FROM records WHERE kind='profile-file-grant' AND id=?").bind(pfGrantId(visit,role)).first();
async function pfTarget(db,actor,visit){
 if(!visit)return actor.id;
 if(!['doctor','facility'].includes(actor.role)||!pfVisit.test(visit))pfFail('A permitted patient visit is required.',403);
 const row=await db.prepare(pfVisitSql+' AND b.id=?').bind(visit).first();
 if(!row)pfFail('A permitted patient visit is required.',403);
 const eligible=actor.role==='doctor'?row.clinician===actor.id:
  !!await db.prepare("SELECT 1 FROM records WHERE kind='manager' AND id=? AND json_extract(data,'$.facility')=?").bind(actor.id,row.facility).first();
 const g=await pfGrant(db,visit,actor.role),grant=g?JSON.parse(g.data):null;
 if(!eligible||grant?.patient!==row.patient||grant.scope!==(actor.role==='doctor'?actor.id:row.facility)||grant.expires<=Date.now())pfFail('A permitted patient visit is required.',403);
 return row.patient;
}
const pfMimeFileLimit=2*1024*1024,pfMimeBodyLimit=3*1024*1024;
async function pfBody(req,limit=12000){
 // Do not rely on a caller-supplied Content-Length. The synthetic fixture fits in a bounded JSON batch.
 if(req.headers.get('content-type')?.split(';')[0]!=='application/json'||!req.body)pfFail('Choose a sample file batch.');
 const reader=req.body.getReader();let chunks=[],n=0;
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;
  if(n>limit){await reader.cancel();pfFail('Sample batch is too large.',413);}
  chunks.push(value);
 }
 const bytes=new Uint8Array(n);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error();return payload;}catch{pfFail('Invalid sample batch.');}
}
export async function profileFiles(req,{db,actor,env,reauth}){
 if(!profileFileEnabled(req,env))return pfJson({error:'Not found.'},404);
 const u=new URL(req.url),bucket=env.PROFILE_FILES_BUCKET,m=req.method;
 const production=env.PRODUCTION===true;
 const prefix=production?'production/':'synthetic/';
 const mimePreview=production||env.PROFILE_FILES_MIME_PREVIEW===true;
 const cutoff=production?'0000-01-01T00:00:00.000Z':pfCutoff(Date.now());
 if(!actor)pfFail('Sign in to manage profile documents.',401);
 if(m==='POST'&&req.headers.get('origin')!==u.origin)pfFail('Cross-site request rejected.',403);
 const note=(event,subject)=>db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),actor.id,event,subject,new Date().toISOString());
 const kind=u.pathname.split('/').at(-1);
 const owned="kind='profile-file' AND id=? AND json_extract(data,'$.owner')=?";
 const live=pfNotDeleted;
 const activeRow=id=>db.prepare("SELECT data FROM records WHERE "+owned+live+pfCutoffSql).bind(id,actor.id,cutoff).first();
 if(production&&kind==='template')return pfJson({error:'Not found.'},404);
 if(!production&&m==='GET'&&kind==='template')return new Response(pfFixture,{headers:{...pfHeaders,'content-type':'application/pdf','content-disposition':'attachment; filename="unicare-synthetic.pdf"'}});
 if(m==='POST'&&kind==='grant'){
  const b=await pfBody(req);
  if(actor.role!=='patient'||typeof b.visit!=='string'||!pfVisit.test(b.visit)||!['doctor','facility'].includes(b.role)||typeof b.allow!=='boolean')pfFail('Only the patient can manage visit upload permission.',403);
  const row=await db.prepare(pfVisitSql+' AND b.id=?').bind(b.visit).first();
  if(!row||row.patient!==actor.id)pfFail('Visit is unavailable.',404);
  const id=pfGrantId(row.id,b.role),scope=b.role==='doctor'?row.clinician:row.facility;
  if(b.allow&&!scope)pfFail('A linked care team is required.',409);
  const op=b.allow?
   db.prepare("INSERT INTO records VALUES ('profile-file-grant',?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data").bind(id,JSON.stringify({patient:actor.id,scope,expires:Date.now()+30*86400000})):
   db.prepare("DELETE FROM records WHERE kind='profile-file-grant' AND id=?").bind(id);
  await db.batch([op,note(b.allow?'document upload permission granted':'document upload permission revoked',row.id)]);
  return pfJson({ok:true});
 }
 if(m==='POST'&&kind==='delete'){
  const b=await pfBody(req),id=b.id;
  if(typeof id!=='string'||!pfUuid.test(id))pfFail('Document not found.',404);
  const current=await reauth();
  if(current?.id!==actor.id||current.role!==actor.role)pfFail('Sign in again to manage profile documents.',401);
  const row=await db.prepare("SELECT data FROM records WHERE "+owned).bind(id,actor.id).first();
  if(!row)pfFail('Document not found.',404);
  if(JSON.parse(row.data).deletion==='purged')return pfJson({ok:true});
  const now=new Date().toISOString();
  await db.batch([
   db.prepare("UPDATE records SET data=? WHERE "+owned+live).bind(JSON.stringify({owner:actor.id,deletion:'pending',deleted:now}),id,actor.id),
   db.prepare("INSERT OR IGNORE INTO audit VALUES (?,?,?,?,?)").bind('profile-file-delete:'+id,actor.id,production?'profile document deletion requested':'sample profile document deletion requested',id,now)
  ]);
  try{
   await bucket.delete(prefix+id);
   await db.prepare("UPDATE records SET data=json_set(data,'$.deletion','purged') WHERE "+owned+" AND json_extract(data,'$.deletion')='pending'").bind(id,actor.id).run();
  }catch{return pfJson({ok:false,pending:true},202);}
  return pfJson({ok:true});
 }
 if(m==='GET'&&kind==='download'){
  const id=u.searchParams.get('id');
  if(!pfUuid.test(id??''))pfFail('Document not found.',404);
  const row=await activeRow(id);
  if(!row)pfFail('Document not found.',404);
  const item=await bucket.get(prefix+id);
  if(!item)pfFail('Document unavailable.',410);
  const saved=JSON.parse(row.data);
  const bytes=production?await pfReadDownload(item.body,pfMimeFileLimit):item.body;
  if(production&&(!bytes||bytes.length!==saved.bytes||await pfDigest(bytes)!==saved.digest))pfFail('Document unavailable.',410);
  const current=await reauth();
  if(current?.id!==actor.id||current.role!==actor.role||!await activeRow(id)){
   if(!production)await item.body?.cancel?.().catch(()=>{});
   pfFail('Document not found.',404);
  }
  await note(production?'profile document downloaded':'sample profile document downloaded',id).run();
  const mime=saved.mime??'application/pdf';
  const downloads={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'};
  if(!Object.hasOwn(downloads,mime))pfFail('Document unavailable.',410);
  const ext=downloads[mime];
  return new Response(bytes,{headers:{...pfHeaders,'content-type':mime,'content-disposition':'attachment; filename="unicare-document.'+ext+'"'}});
 }
 if(m==='GET'&&kind==='profile-files'){
  if(production)await env.PROFILE_FILES_RECONCILE?.().catch(()=>{});
  const docs=await db.prepare("SELECT id,data FROM records WHERE kind='profile-file' AND json_extract(data,'$.owner')=?" + live + pfCutoffSql + " ORDER BY json_extract(data,'$.created') DESC,id DESC LIMIT 50").bind(actor.id,cutoff).all();
  let visits=[];
  if(actor.role==='patient'){
   const rows=await db.prepare(pfVisitSql+' AND b.patient=? ORDER BY b.id LIMIT 50').bind(actor.id).all();
   visits=rows.results.map(r=>r.id);
  }else if(['doctor','facility'].includes(actor.role)){
   const rows=await db.prepare(pfVisitSql+` AND EXISTS(
    SELECT 1 FROM records g WHERE g.kind='profile-file-grant' AND g.id=b.id||'-'||?
    AND json_extract(g.data,'$.patient')=b.patient AND json_extract(g.data,'$.expires')>?
    AND json_extract(g.data,'$.scope')=${actor.role==='doctor'?"json_extract(d.data,'$.account')":"f.id"}
   ) AND `+(actor.role==='doctor'?"json_extract(d.data,'$.account')=?":"f.id=(SELECT json_extract(data,'$.facility') FROM records WHERE kind='manager' AND id=?)")+' ORDER BY b.id LIMIT 50').bind(actor.role,Date.now(),actor.id).all();
   visits=rows.results.map(r=>r.id);
  }
  const pending=await db.prepare("SELECT id FROM records WHERE kind='profile-file' AND json_extract(data,'$.owner')=? AND json_extract(data,'$.deletion')='pending' ORDER BY id LIMIT 50").bind(actor.id).all();
  return pfJson({...(mimePreview?{mimePreview:true}:{}),...(production?{production:true}:{}),visits,pendingDeletes:pending.results.map(r=>r.id),items:docs.results.map(r=>{const {name,category,created}=JSON.parse(r.data);return {id:r.id,name,category,created};})});
 }
 if(m!=='POST'||kind!=='profile-files')return pfJson({error:'Not found.'},404);
 const b=await pfBody(req,mimePreview?pfMimeBodyLimit:undefined);
 if(b.visit!==undefined&&(typeof b.visit!=='string'||!b.visit||!pfVisit.test(b.visit)))pfFail('Invalid visit reference.');
 const target=await pfTarget(db,actor,b.visit);
 if(!Array.isArray(b.files)||b.files.length<1||b.files.length>(mimePreview?1:5)||
  b.files.some(f=>!f||!pfKinds.has(f.category)||(b.visit&&!['report','lab'].includes(f.category))))pfFail('Invalid sample selection.');
 let contents;
 if(mimePreview){
  const f=b.files[0];
  if(typeof f.data!=='string'||f.data.length>4*Math.ceil(pfMimeFileLimit/3)||f.data.length%4!==0||/[^A-Za-z0-9+/=]/.test(f.data))pfFail('Invalid or oversized test file.',413);
  let bytes;
  try{bytes=Uint8Array.from(atob(f.data),c=>c.charCodeAt(0));}catch{pfFail('Invalid test file.');}
  if(bytes.length>pfMimeFileLimit)pfFail('Test file is too large.',413);
  const surface=target!==actor.id||actor.role==='patient'?'patient-document':actor.role==='doctor'?'doctor-document':'profile-document';
  const mime=profileMediaUploadType(surface,f.name,bytes);
  if(!mime)pfFail('Choose a PDF, PNG, JPG or JPEG with a matching extension.',415);
  contents=[{bytes,mime}];
 }else{
  if(b.files.some(f=>f.data!==pfEncoded||typeof f.name!=='string'||!/^sample[-a-z0-9_]{0,35}\.pdf$/i.test(f.name)))pfFail('Only 1–5 unchanged synthetic PDFs named sample*.pdf are accepted.');
  contents=b.files.map(()=>({bytes:pfText.encode(pfFixture),mime:'application/pdf'}));
 }
 const atCapacity=async()=>(await db.prepare(pfOwnerDocumentCount).bind(target).first()).n+b.files.length>pfOwnerCap;
 const quotaExceeded=()=>pfFail('This profile has reached its file limit.',409);
 if(await atCapacity())quotaExceeded();
 const ids=b.files.map(()=>crypto.randomUUID()),attempted=[];
 try{
  for(const [i,id] of ids.entries()){
   attempted.push(id); // A failed PUT can still have written the object.
   await bucket.put(prefix+id,contents[i].bytes,{httpMetadata:{contentType:contents[i].mime}});
  }
  const current=await reauth();
  if(current?.id!==actor.id||current.role!==actor.role||await pfTarget(db,current,b.visit)!==target)pfFail('Upload permission is no longer available.',403);
  const now=new Date().toISOString();
  const descriptors=production?await Promise.all(contents.map(async({bytes,mime})=>({
   bytes:bytes.length,digest:await pfDigest(bytes),name:'Document.'+({'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'}[mime])
  }))):[];
  // Enforce the owner cap inside the same SQLite write that publishes the
  // production manifest. The earlier check saves storage requests but cannot
  // distinguish simultaneous uploads to the same owner's final slot.
  if(production){
   const id=ids[0],f=b.files[0],mime=contents[0].mime,d=descriptors[0];
   const manifest=JSON.stringify({owner:target,by:actor.id,category:f.category,mime,created:now,...d});
   let eligibility='',params=[];
   if(b.visit){
    const scope=actor.role==='doctor'
     ?"json_extract(d.data,'$.account')=?"
     :"f.id=(SELECT json_extract(data,'$.facility') FROM records WHERE kind='manager' AND id=?)";
    const currentRecipient=actor.role==='doctor'?"json_extract(d.data,'$.account')":"f.id";
    // Check the visit grant at the actual write, not only before storage.
    eligibility=" AND EXISTS ("+pfVisitSql+
     " AND b.id=? AND b.patient=? AND "+scope+" AND EXISTS (SELECT 1 FROM records g WHERE g.kind='profile-file-grant' AND g.id=?"+
     " AND json_extract(g.data,'$.patient')=p.id AND json_extract(g.data,'$.scope')="+currentRecipient+" AND json_extract(g.data,'$.expires')>?))";
    params=[b.visit,target,actor.id,pfGrantId(b.visit,actor.role),Date.now()];
   }
   const written=await db.batch([
    db.prepare("INSERT INTO records SELECT 'profile-file',?,? WHERE ("+pfOwnerDocumentCount+") < ?"+eligibility)
     .bind(id,manifest,target,pfOwnerCap,...params),
    db.prepare('INSERT INTO audit SELECT ?,?,?,?,? WHERE changes()=1')
     .bind(crypto.randomUUID(),actor.id,'profile document uploaded',id,now)
   ]);
   if(written[0].meta.changes!==1){
    if(b.visit&&await pfTarget(db,current,b.visit)!==target)pfFail('Upload permission is no longer available.',403);
    quotaExceeded();
   }
  }else{
   await db.batch(b.files.flatMap((f,i)=>[
    db.prepare("INSERT INTO records VALUES ('profile-file',?,?)").bind(ids[i],JSON.stringify({owner:target,by:actor.id,name:f.name,category:f.category,mime:contents[i].mime,created:now,...(descriptors[i]||{})})),
    note(production?'profile document uploaded':'sample profile document uploaded',ids[i])
   ]));
  }
 }catch(e){
  // A failed response from batch() is not proof the manifest did not commit.
  // Only delete bytes after claiming an absent manifest in SQLite, and retain
  // a pending tombstone if storage cleanup or the final acknowledgement fails.
  await Promise.allSettled(attempted.map(id=>pfAbandonFixture(db,bucket,id,prefix)));
  if(Number.isInteger(e.code))throw e;
  pfFail('Test file storage is unavailable.',503);
 }
 return pfJson({saved:ids.length},201);
}

async function pfAbandonFixture(db,bucket,id,prefix='synthetic/'){
 const now=new Date().toISOString();
 const claim=await db.prepare("INSERT OR IGNORE INTO records VALUES ('profile-file',?,?)")
  .bind(id,JSON.stringify({deletion:'pending',deleted:now,abandoned:true})).run();
 if(claim.meta.changes!==1)return; // Published, already claimed, or uncertain: keep the bytes.
 await bucket.delete(prefix+id);
 await db.prepare("UPDATE records SET data=json_set(data,'$.deletion','purged') WHERE "+pfKindSql+
  " AND id=? AND json_extract(data,'$.abandoned')=1 AND json_extract(data,'$.deletion')='pending'")
  .bind(id).run();
}

// Internal event only; no HTTP route or deployed schedule. Use solely with a fresh
// synthetic DB and a dedicated preview bucket. Never list/delete arbitrary R2 keys.
export async function maintainProfileFileFixtures(env){
 if(env.PRODUCTION===true||env.PROFILE_FILES_PREVIEW!==true||
    env.PROFILE_FILES_MAINTENANCE_PREVIEW!==true||!env.DB||!env.PROFILE_FILES_BUCKET)return;
 const {DB:db,PROFILE_FILES_BUCKET:bucket}=env,now=Date.now();
 const timestamp=new Date(now).toISOString(),cutoff=pfCutoff(now);
 const expired=(await db.prepare("SELECT id,json_extract(data,'$.owner') AS owner FROM records WHERE "+
  pfKindSql+pfNotDeleted+pfExpiredSql+" ORDER BY json_extract(data,'$.created'),id LIMIT ?")
  .bind(cutoff,pfCleanupBatch).all()).results;
 for(const {id,owner} of expired){
  if(!pfUuid.test(id)||typeof owner!=='string'||!owner)continue;
  // Match the same age/owner at write time. Audit only the successful transition.
  const changed=db.prepare("UPDATE records SET data=? WHERE "+pfKindSql+" AND id=? AND json_extract(data,'$.owner')=?"+pfNotDeleted+pfExpiredSql)
   .bind(JSON.stringify({owner,deletion:'pending',deleted:timestamp}),id,owner,cutoff);
  const audit=db.prepare("INSERT OR IGNORE INTO audit SELECT ?,?,?,?,? WHERE changes()=1")
   .bind('profile-file-expiry:'+id,'fixture-maintenance','sample profile document expired',id,timestamp);
  await db.batch([changed,audit]);
 }
 const pending=(await db.prepare("SELECT id FROM records WHERE "+pfKindSql+
  " AND json_extract(data,'$.deletion')='pending' AND coalesce(json_extract(data,'$.retryAfter'),0)<=?"+
  " ORDER BY coalesce(json_extract(data,'$.retryAfter'),0),id LIMIT ?").bind(now,pfCleanupBatch).all()).results;
 for(const {id} of pending){
  if(!pfUuid.test(id))continue;
  const pendingById=pfKindSql+" AND id=? AND json_extract(data,'$.deletion')='pending'";
  try{
   await bucket.delete('synthetic/'+id);
   await db.prepare("UPDATE records SET data=json_remove(json_set(data,'$.deletion','purged'),'$.retryAfter') WHERE "+pendingById).bind(id).run();
  }catch{
   // Rotate unavailable entries so an older failed object cannot block the queue.
   await db.prepare("UPDATE records SET data=json_set(data,'$.retryAfter',?) WHERE "+pendingById).bind(now+pfRetryDelay,id).run();
  }
 }
}
