// Optional, disposable loopback fixture for the Dropzone browser regression.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';
const productionParity=process.argv.includes('--production-parity');
const canonical='https://www.unicareegy.com';
const d=new DatabaseSync(':memory:'),objects=new Map();
d.exec(await readFile(new URL('../drizzle/0000_unicare.sql',import.meta.url),'utf8'));
const sql=(query,params=[])=>({bind:(...next)=>sql(query,next),async first(){return d.prepare(query).get(...params);},async all(){return {results:d.prepare(query).all(...params)};},execute(){return {meta:d.prepare(query).run(...params)};},async run(){return this.execute();}});
const DB={prepare:sql,async batch(statements){d.exec('BEGIN');try{const res=statements.map(s=>s.execute());d.exec('COMMIT');return res;}catch(error){d.exec('ROLLBACK');throw error;}}};
const env={DB,...(productionParity?{PRODUCTION:true,PROFILE_FILES_LIVE:true,PROFILE_AVATAR_LIVE:'1',CMS_COVER_LIVE:'1'}:{PROFILE_FILES_PREVIEW:true,PROFILE_FILES_MIME_PREVIEW:true,PROFILE_AVATAR_FIXTURE:'1',CMS_COVER_FIXTURE:'1'}),PROFILE_FILES_BUCKET:{
 async put(k,v){objects.set(k,v);},async delete(k){objects.delete(k);},async get(k){return objects.has(k)?{body:objects.get(k)}:null;}
}};
const sessions={};
for(const [id,role] of [['dropzonepatient','patient'],['dropzoneother','patient'],['dropzonedoctor','doctor'],['dropzoneadmin','admin']]){
 d.prepare('INSERT INTO accounts(id,username,role,display,salt,secret) VALUES (?,?,?,?,?,?)').run(id,id,role,'Synthetic '+id,'-','-');
 const token=crypto.randomUUID();
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
 d.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest,id,Date.now()+5*60*1000);sessions[role==='doctor'?role:id]=token;
}
const put=d.prepare('INSERT INTO records VALUES (?,?,?)');
put.run('doctor','DZD',JSON.stringify({active:true,account:'dropzonedoctor',facility:'DZF'}));
put.run('facility','DZF',JSON.stringify({active:true,type:'Hospital',name:'Fictional test hospital',gallery:[]}));
d.prepare('INSERT INTO slots VALUES (?,?,?,?)').run('dzslot','DZD','2025-11-01','10:00');
d.prepare('INSERT INTO bookings VALUES (?,?,?,?,?)').run('dzvisit','dropzonepatient','dzslot','Attended',JSON.stringify({doctor:'DZD',facility:'DZF'}));
const server=createServer(async (req,res)=>{
 try{
  const base='http://127.0.0.1:'+server.address().port;
  if(req.headers.host!==new URL(base).host||!req.url.startsWith('/')||req.url.startsWith('//')){res.writeHead(400);res.end();return;}
  // Emulate only the Worker request origin. The browser, server, data and
  // storage stay on loopback; this does not reach the public domain or R2.
  const url=(productionParity?canonical:base)+req.url;
  const headers=new Headers(req.headers);
  if(productionParity&&headers.get('origin')===base)headers.set('origin',canonical);
  if(req.url==='/__fixture_status'){res.end(JSON.stringify({objects:objects.size,media:d.prepare("SELECT COUNT(*) AS n FROM records WHERE kind IN ('private-avatar','cms-cover')").get().n}));return;}
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const response=await worker.fetch(new Request(url,{method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined}),env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500);res.end(error.message);}
});
server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({base:'http://127.0.0.1:'+server.address().port,sessions})));
