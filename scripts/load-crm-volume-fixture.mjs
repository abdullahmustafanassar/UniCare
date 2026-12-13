// One-time operator command. Never called by a build, request handler, or startup.
import {createClient} from '@libsql/client/web';
import {createCrmVolumePayload,crmVolumeStatements} from '../worker/crm-volume-seed.mjs';

const [mode,confirmedHost,...extra]=process.argv.slice(2);
if(extra.length||!['--preflight','--apply-after-guard-deploy'].includes(mode)||!confirmedHost){
 throw Error('Usage: node scripts/load-crm-volume-fixture.mjs --preflight|--apply-after-guard-deploy exact-db-host');
}
const url=new URL(process.env.TURSO_DATABASE_URL||'invalid:');
const authToken=process.env.TURSO_AUTH_TOKEN;
if(!['libsql:','https:'].includes(url.protocol)||url.hostname!==confirmedHost||url.username||url.password||!authToken){
 throw Error('Set a matching explicit remote Turso host and the existing operator credential via environment variables.');
}
const client=createClient({url:url.href,authToken});
const counts=`SELECT 'accounts' AS table_name,count(*) AS n FROM accounts WHERE id GLOB 'qa-live-*'
 UNION ALL SELECT 'records',count(*) FROM records WHERE id GLOB 'qa-live-*'
 UNION ALL SELECT 'documents',count(*) FROM documents WHERE id GLOB 'qa-live-*'
 UNION ALL SELECT 'slots',count(*) FROM slots WHERE id GLOB 'qa-live-*'
 UNION ALL SELECT 'bookings',count(*) FROM bookings WHERE id GLOB 'qa-live-*'`;
const read=async()=>Object.fromEntries((await client.execute(counts)).rows.map(r=>[r.table_name,Number(r.n)]));
try{
 const marker=(await client.execute("SELECT data FROM records WHERE kind='internal' AND id='crm-volume-synthetic-v1'")).rows[0]?.data;
 const planIds=(await client.execute("SELECT id,json_extract(data,'$.plan') AS plan FROM records WHERE kind='insurer' AND json_extract(data,'$.active')=1 ORDER BY id")).rows.map(r=>[r.id,r.plan]);
 const before=await read();
 if(mode==='--preflight'){
  console.log(JSON.stringify({mode,planIds,alreadyInstalled:!!marker,counts:before}));
 }else{
  const bundle=await createCrmVolumePayload();
  const result=await client.batch(crmVolumeStatements(bundle),'write');
  const after=await read();
  const required={accounts:200,records:370,documents:300,slots:1100,bookings:1000};
  if(Object.entries(required).some(([kind,n])=>after[kind]!==n))throw Error('The stored counts did not reconcile; do not retry blindly.');
  console.log(JSON.stringify({mode,alreadyInstalled:!result.at(-1).rowsAffected,counts:after}));
 }
}finally{client.close();}
