// Vercel Node-only loader. The authoring tool and in-memory QA generator are never imported here.
import {createHash} from 'node:crypto';
import {brotliDecompressSync} from 'node:zlib';
import {volumeBrotli,volumeDate,volumeDigest} from './crm-volume-payload.mjs';
import {crmVolumeStatements,volumeMarker,volumeBounds} from './crm-volume-statements.mjs';

export const volumeRelease='dec13-v1';
export function qualifiesVolumeAdminRead(req,{production,canonical,seed}){
 const url=new URL(req.url);
 return production===true&&url.origin===canonical&&req.method==='GET'&&url.pathname==='/api/cms/dashboard'&&!url.search&&
  seed===volumeRelease&&req.headers.get('sec-fetch-site')==='same-origin'&&req.headers.get('x-unicare-admin-read')==='dashboard';
}
const singleFlight=new WeakMap();
const prefix="id GLOB 'qa-live-*'";
const entries=Object.keys(volumeBounds);
const countSQL=entries.map(t=>"SELECT '"+t+"' AS kind,count(*) AS count FROM "+t+" WHERE "+prefix).join(' UNION ALL ');
const clinicalSQL=[
 "SELECT 'patients' AS kind,count(*) AS count FROM accounts WHERE role='patient' AND active=0 AND lookup=0 AND "+prefix,
 "SELECT 'doctors',count(*) FROM accounts WHERE role='doctor' AND active=0 AND lookup=0 AND "+prefix,
 "SELECT 'hospitals',count(*) FROM records WHERE kind='facility' AND json_extract(data,'$.type')='Hospital' AND json_extract(data,'$.active')=0 AND "+prefix,
 "SELECT 'clinics',count(*) FROM records WHERE kind='facility' AND json_extract(data,'$.type')='Clinic' AND json_extract(data,'$.active')=0 AND "+prefix,
 "SELECT 'clinicianRecords',count(*) FROM records WHERE kind='doctor' AND json_extract(data,'$.active')=0 AND "+prefix,
 "SELECT 'reservations',count(*) FROM bookings WHERE state='Confirmed' AND json_extract(data,'$.qaFixture')=1 AND "+prefix
].join(' UNION ALL ');
const clinicalTargets={patients:100,doctors:100,hospitals:20,clinics:50,clinicianRecords:100,reservations:1000};
const numbers=r=>Object.fromEntries(r.results.map(x=>[x.kind,Number(x.count)]));
const matches=(got,want)=>Object.entries(want).every(([label,n])=>got[label]===n);

export function decodeVolumePayload(){
 const bytes=brotliDecompressSync(Buffer.from(volumeBrotli,'base64'),{maxOutputLength:1_500_000});
 if(createHash('sha256').update(bytes).digest('hex')!==volumeDigest)throw Error('Fixture digest mismatch');
 const payload=JSON.parse(bytes.toString());
 if(payload.today!==volumeDate)throw Error('Fixture date mismatch');
 return payload;
}

async function installed(DB){
 const marker=await DB.prepare("SELECT data FROM records WHERE kind='internal' AND id=?").bind(volumeMarker).first();
 if(!marker)return null;
 const meta=JSON.parse(marker.data);
 if(meta.version!==1||meta.simulated!==true)throw Error('Fixture marker mismatch');
 const [stored,counts]=await Promise.all([DB.prepare(countSQL).all(),DB.prepare(clinicalSQL).all()]).then(r=>r.map(numbers));
 if(!matches(stored,volumeBounds)||!matches(counts,clinicalTargets))throw Error('Fixture counts mismatch');
 return {release:volumeRelease,state:'installed',...counts};
}

export function installVolumeOnAdminRead(DB,log=console){
 let running=singleFlight.get(DB);
 if(!running){
  running=(async()=>{
   try{
    const existing=await installed(DB);
    if(existing)return existing;
    const stmts=crmVolumeStatements(decodeVolumePayload()).map(({sql,args})=>DB.prepare(sql).bind(...args));
    await DB.batch(stmts);
    const result=await installed(DB);
    if(!result)throw Error('Fixture marker missing');
    log.info('UniCare synthetic CMS volume:',JSON.stringify(result));
    return result;
   }catch{
    // No paths, SQL text, network URLs, environment values, or user data in the logs/UI.
    log.warn('UniCare synthetic CMS volume:',JSON.stringify({release:volumeRelease,state:'blocked'}));
    return {release:volumeRelease,state:'blocked'};
   }
  })();
  singleFlight.set(DB,running);
 }
 return running;
}
