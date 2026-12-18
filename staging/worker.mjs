import {DurableObject} from 'cloudflare:workers';
import app from '../dist/server/index.js';
import schema from '../dist/server/stage-schema.mjs';

const host='unicare-uploads-staging.arrow-solutions-eg.workers.dev';
const canonical='https://www.unicareegy.com';
const noStore={'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow'};
const json=(x,s=200)=>Response.json(x,{status:s,headers:noStore});
const hidden=()=>json({error:'Not found'},404);
const allowedApi=new Set(['/api/profile','/api/profile-files','/api/profile-files/download','/api/profile-files/delete','/api/profile-files/grant','/api/logout']);
async function gated(req,env){
 const u=new URL(req.url),token=req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(u.protocol!=='https:'||u.host!==host||!token||!(Date.now()<Date.parse(env.UC_STAGE_UNTIL)))return false;
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const expected=env.UC_STAGE_GATE??'';
 let diff=expected.length^64;
 const actual=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 for(let i=0;i<64;i++)diff|=actual.charCodeAt(i)^(expected.charCodeAt(i)||0);
 return diff===0;
}
export default {async fetch(req,env){
 if(!await gated(req,env))return hidden();
 return env.UC_STAGE_DB.getByName('fictional-upload-check-v1').fetch(req);
}};
export class UniCareStageDB extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);
  const sql=ctx.storage.sql;
  const execute=(query,params)=>{const c=sql.exec(query,...params);const results=c.toArray();return {results,meta:{changes:sql.exec('SELECT changes() AS n').one().n}};};
  const prep=(query,params=[])=>({bind:(...next)=>prep(query,next),execute:()=>execute(query,params),async first(col){const r=execute(query,params).results[0]??null;return col?r?.[col]??null:r;},async all(){return execute(query,params);},async run(){return execute(query,params);}});
  this.db={prepare:prep,async batch(statements){return ctx.storage.transactionSync(()=>statements.map(s=>s.execute()));}};
  ctx.blockConcurrencyWhile(async()=>{
   for(const statement of schema)sql.exec(statement);
   sql.exec('CREATE TABLE IF NOT EXISTS uc_stage_seed (id TEXT PRIMARY KEY)');
   if(sql.exec("SELECT id FROM uc_stage_seed WHERE id='v1'").toArray().length)return;
   ctx.storage.transactionSync(()=>{
    const accounts=[['dropzonepatient','patient',env.UC_STAGE_PATIENT],['dropzoneother','patient',env.UC_STAGE_OTHER],['dropzonedoctor','doctor',env.UC_STAGE_DOCTOR]];
    for(const [id,role,digest] of accounts){
     if(!/^[a-f0-9]{64}$/.test(digest??''))throw Error('Invalid staging seed');
     sql.exec('INSERT INTO accounts(id,username,role,display,salt,secret) VALUES (?,?,?,?,?,?)',id,id,role,'Fictional '+id,'!','!');
     sql.exec('INSERT INTO sessions VALUES (?,?,?)',digest,id,Date.parse(env.UC_STAGE_UNTIL));
    }
    sql.exec('INSERT INTO records VALUES (?,?,?)','doctor','DZD',JSON.stringify({active:true,account:'dropzonedoctor',facility:'DZF'}));
    sql.exec('INSERT INTO records VALUES (?,?,?)','facility','DZF',JSON.stringify({active:true,type:'Hospital',name:'Fictional test hospital',gallery:[]}));
    sql.exec('INSERT INTO slots VALUES (?,?,?,?)','dzslot','DZD','2025-11-01','10:00');
    sql.exec('INSERT INTO bookings VALUES (?,?,?,?,?)','dzvisit','dropzonepatient','dzslot','Attended',JSON.stringify({doctor:'DZD',facility:'DZF'}));
    sql.exec("INSERT INTO uc_stage_seed VALUES ('v1')");
   });
  });
 }
 async fetch(req){
  const url=new URL(req.url), path=url.pathname;
  if(path==='/__stage/status'&&req.method==='GET'){
   const list=await this.env.UC_STAGE_BUCKET.list({limit:2});
   const files=this.ctx.storage.sql.exec("SELECT count(*) AS n FROM records WHERE kind='profile-file' AND coalesce(json_extract(data,'$.deletion'),'')<>'purged'").one().n;
   return json({objects:list.objects.length,truncated:list.truncated,files});
  }
  if(!['GET','POST'].includes(req.method))return hidden();
  if(path.startsWith('/api/')&&!allowedApi.has(path))return hidden();
  if(!path.startsWith('/api/')&&req.method!=='GET')return hidden();
  const headers=new Headers(req.headers);headers.delete('authorization');
  if(headers.get('origin')===url.origin)headers.set('origin',canonical);
  const r=new Request(canonical+path+url.search,{method:req.method,headers,body:req.method==='POST'?req.body:undefined});
  const result=await app.fetch(r,{DB:this.db,PRODUCTION:true,PROFILE_FILES_LIVE:true,PROFILE_FILES_BUCKET:this.env.UC_STAGE_BUCKET});
  if(result.status>=300&&result.status<400)return hidden();
  const out=new Response(result.body,result);for(const [k,v] of Object.entries(noStore))out.headers.set(k,v);return out;
 }
}
