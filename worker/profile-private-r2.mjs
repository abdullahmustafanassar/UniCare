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
    SELECT 'profile-r2-reservation', ?, CAST(? AS TEXT)
    WHERE ? + (SELECT COALESCE(SUM(CAST(data AS INTEGER)),0) FROM records WHERE kind='profile-r2-reservation') <= ?`).bind(id,bytes.length,bytes.length,capacity).run();
   if(r.meta.changes!==1)throw quotaError();
   await transport.put(id,bytes,options.httpMetadata.contentType);
  },
  async get(key){
   const id=objectId(key);
   await reserveOp();
   return transport.get(id);
  },
  async delete(key){
   const id=objectId(key);
   await reserveOp();
   await transport.delete(id);
   await db.prepare("DELETE FROM records WHERE kind='profile-r2-reservation' AND id=?").bind(id).run();
  }
 };
}

export const liveProfileRequest=(url,env=process.env)=>env.VERCEL_ENV==='production' &&
 env.UNICARE_PROFILE_DOCUMENTS_LIVE==='1' && url.origin==='https://www.unicareegy.com' &&
 (url.pathname==='/api/profile-files'||/^\/api\/profile-files\/(?:delete|download|grant|template)$/.test(url.pathname));
