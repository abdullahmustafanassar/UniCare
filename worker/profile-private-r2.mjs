import {AwsClient} from 'aws4fetch';

const BUCKET='unicare-profile-documents-eu';
const STEM='private-profile-documents/v1/';
const LIMIT=2*1024*1024;
const validKey=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const allowed=new Set(['application/pdf','image/png','image/jpeg']);

export function privateProfileBucket(env=process.env,{fetcher=fetch}={}){
 const {PROFILE_R2_ACCOUNT:account,PROFILE_R2_KEY_ID:accessKeyId,PROFILE_R2_KEY_SECRET:secretAccessKey}=env;
 if(!/^[a-f0-9]{32}$/.test(account??'')||!/^[a-f0-9]{32}$/.test(accessKeyId??'')||!/^[a-f0-9]{64}$/.test(secretAccessKey??''))return null;
 const client=new AwsClient({accessKeyId,secretAccessKey,region:'auto',service:'s3',retries:0});
 const base='https://'+account+'.eu.r2.cloudflarestorage.com/'+BUCKET+'/';
 const send=async(method,key,options={})=>{
  if(!validKey.test(key))throw Error('Invalid document storage key.');
  const signed=await client.sign(base+STEM+key,{method,redirect:'error',signal:AbortSignal.timeout(5000),...options});
  return fetcher(signed);
 };
 return {
  async put(key,bytes,mime){
   if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMIT||!allowed.has(mime))throw Error('Invalid document storage content.');
   const res=await send('PUT',key,{body:bytes,headers:{'content-type':mime,'if-none-match':'*'}});
   await res.body?.cancel();
   if(!res.ok)throw Error('Document write failed.');
  },
  async get(key){
   const res=await send('GET',key);
   if(res.status===404){await res.body?.cancel();return null;}
   const size=Number(res.headers.get('content-length'));
   if(!res.ok||!res.body||!Number.isSafeInteger(size)||size<1||size>LIMIT){await res.body?.cancel();throw Error('Document read failed.');}
   return {body:res.body};
  },
  async delete(key){
   const res=await send('DELETE',key);
   await res.body?.cancel();
   if(!res.ok&&res.status!==404)throw Error('Document deletion failed.');
  }
 };
}

const MiB=1024*1024;
const quotaError=()=>Object.assign(Error('Document storage limit reached.'),{code:429});
export function meteredProfileBucket(db,transport,{now=Date.now,ops=1000,capacity=64*MiB}={}){
 const reserveOp=async()=>{
  const month=new Date(now()).toISOString().slice(0,7);
  const r=await db.prepare(`INSERT INTO records VALUES ('profile-r2-ops',?, '1')
    ON CONFLICT(kind,id) DO UPDATE SET data=CAST(CAST(records.data AS INTEGER)+1 AS TEXT)
    WHERE CAST(records.data AS INTEGER) < ?`).bind(month,ops).run();
  if(r.meta.changes!==1)throw quotaError();
 };
 const objectId=key=>{
  if(!key.startsWith('production/')||!validKey.test(key.slice(11)))throw Error('Invalid storage namespace.');
  return key.slice(11);
 };
 return {
  async put(key,bytes,options){
   const id=objectId(key);
   await reserveOp();
   // Single SQLite write statement serializes concurrent capacity reservations.
   const r=await db.prepare(`INSERT INTO records(kind,id,data)
    SELECT 'profile-r2-reservation', ?, ?
    WHERE ? + (SELECT COALESCE(SUM(COALESCE(json_extract(data,'$.bytes'),CAST(data AS INTEGER))),0) FROM records WHERE kind='profile-r2-reservation') <= ?`).bind(id,JSON.stringify({bytes:bytes.length,reservedAt:now()}),bytes.length,capacity).run();
   if(r.meta.changes!==1)throw quotaError();
   await transport.put(id,bytes,options.httpMetadata.contentType);
  },
  async get(key){
   const id=objectId(key);
   await reserveOp();
   return transport.get(id);
  },
  async delete(key,{retainReservation=false}={}){
   const id=objectId(key);
   // R2 DeleteObject is free. Exhausted read/write quota must not block
   // owner removal or maintenance cleanup of an already authorized key.
   await transport.delete(id);
   if(!retainReservation)await db.prepare("DELETE FROM records WHERE kind='profile-r2-reservation' AND id=?").bind(id).run();
  }
 };
}

export const liveProfileHost=(url,env=process.env)=>env.VERCEL_ENV==='production' &&
 env.UNICARE_PROFILE_DOCUMENTS_LIVE==='1' && url.origin==='https://www.unicareegy.com';
export const liveProfileRequest=(url,env=process.env)=>liveProfileHost(url,env)&&
 (url.pathname==='/api/profile-files'||/^\/api\/profile-files\/(?:delete|download|grant)$/.test(url.pathname));

// Internal maintenance entry point only. Never enumerates the bucket or applies
// a retention deadline to ready records. One hour exceeds the request lifetime
// and transport timeout; it is an interrupted-operation grace, not retention.
export async function reconcilePrivateProfileDocuments(db,bucket,{now=Date.now,limit=10}={}){
 const ts=now(),after=new Date(ts).toISOString();
 const grace=60*60*1000,backoff=15*60*1000;
 if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid maintenance batch.');
 const rows=await db.prepare(`SELECT r.id
 FROM records r LEFT JOIN records f ON f.kind='profile-file' AND f.id=r.id
 WHERE r.kind='profile-r2-reservation'
 AND json_extract(r.data,'$.reservedAt')<=?
 AND coalesce(json_extract(r.data,'$.retryAt'),0)<=?
 AND (f.id IS NULL OR json_extract(f.data,'$.deletion')='pending')
 ORDER BY r.id LIMIT ?`).bind(ts-grace,ts,limit).all();
 let purged=0,pending=0;
 for(const {id} of rows.results){
  if(!validKey.test(id))continue;
  // Claim and schedule retry atomically; a competing/late upload cannot
  // publish past this tombstone, and a competing sweep cannot double-claim.
  const claim=await db.batch([
   db.prepare(`UPDATE records SET data=json_set(data,'$.retryAt',?)
     WHERE kind='profile-r2-reservation' AND id=?
     AND json_extract(data,'$.reservedAt')<=?
     AND coalesce(json_extract(data,'$.retryAt'),0)<=?
     AND NOT EXISTS (SELECT 1 FROM records WHERE kind='profile-file' AND id=? AND coalesce(json_extract(data,'$.deletion'),'')<>'pending')`)
      .bind(ts+backoff,id,ts-grace,ts,id),
   db.prepare(`INSERT OR IGNORE INTO records
      SELECT 'profile-file',?,? WHERE changes()=1`)
      .bind(id,JSON.stringify({deletion:'pending',deleted:after,abandoned:true}))
  ]);
  if(claim[0].meta.changes!==1)continue;
  try{
   // Keep reservation until both bytes and audit transition are confirmed.
   // Maintenance tombstones must survive any uncertain remote response.
   await bucket.delete('production/'+id,{retainReservation:true});
   await db.batch([
    db.prepare(`UPDATE records SET data=json_set(data,'$.deletion','purged')
      WHERE kind='profile-file' AND id=? AND json_extract(data,'$.deletion')='pending'`).bind(id),
    db.prepare(`INSERT OR IGNORE INTO audit VALUES (?,?,?,?,?)`)
      .bind('profile-private-reconcile:'+id,'profile-maintenance','interrupted profile file deletion reconciled',id,after),
    db.prepare("DELETE FROM records WHERE kind='profile-r2-reservation' AND id=?").bind(id)
   ]);
   purged++;
  }catch{pending++;}
 }
 return {purged,pending};
}
