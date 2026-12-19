import {maintainProfileFileFixtures,profileFileEnabled,profileFiles} from './profile-files.mjs';
import {profileMediaUploadType} from './profile-upload-type.mjs';
import {isArabicPath, stripLocalePath, ucareLocaleHref, ucLanguageSwitch, ucArabicFooterAndNav, ucArabicIndexedPaths, ucArabicMetadata} from '../public/locale.mjs';
import {handleAccountRecovery} from './account-recovery.mjs';
import {providers as initialProviders,plans as initialPlans} from '../public/engine.mjs';
import {articles} from '../public/blog-seed.mjs';
import {blogPhotos} from './blog-photos.mjs';
import {legacy} from './blog-legacy.mjs';
import {facilityDetails} from '../public/facility-seed.mjs';
import {referenceFacilities} from './reference-facilities.mjs';
const json=(o,status=200,h={})=>Response.json(o,{status,headers:{'x-robots-tag':'noindex, nofollow','cache-control':'no-store','x-content-type-options':'nosniff',...h}});
const list=async (db,kind)=>(await db.prepare('SELECT id,data FROM records WHERE kind=? ORDER BY id').bind(kind).all()).results.map(r=>({...JSON.parse(r.data),id:r.id}));
const entry=async(db,k,id)=>{const r=await db.prepare('SELECT data FROM records WHERE kind=? AND id=?').bind(k,id).first();return r?{...JSON.parse(r.data),id}:null};
const save=(db,k,id,data)=>db.prepare('INSERT INTO records(kind,id,data) VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data').bind(k,id,JSON.stringify(data)).run();
const clean=(v,n=100)=>typeof v==='string'?v.trim().slice(0,n):'';
const isVolumeFixture=id=>typeof id==='string'&&id.toLowerCase().startsWith('qa-live-');
const key=v=>/^[A-Za-z0-9_-]{1,64}$/.test(v??'');
const bad=(s,c=400)=>{throw Object.assign(new Error(s),{code:c})};
const enc=new TextEncoder();
const uid=()=>crypto.randomUUID();
async function hex(bytes){return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function hash(pass,salt){const k=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},k,256))}
async function tokenKey(token){return hex(await crypto.subtle.digest('SHA-256',enc.encode(token)))}
const safeUser=a=>({id:a.id,username:a.username,role:a.role,display:a.display,lookup:!!a.lookup});
const cookie=r=>r.headers.get('cookie')?.match(/(?:^|; )uc_session=([A-Za-z0-9-]{36})(?:;|$)/)?.[1];
async function auth(db,r){const x=cookie(r);if(!x)return null;return db.prepare("SELECT a.* FROM accounts a JOIN sessions s ON s.account_id=a.id WHERE s.token=? AND s.expires>? AND a.active=1 AND a.id NOT GLOB 'qa-live-*'").bind(await tokenKey(x),Date.now()).first()}
const audit=(db,a,event,subject)=>db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)').bind(uid(),a.id,event,subject,new Date().toISOString()).run();
const bulkKinds=new Set(['article','social','doctor','facility']);
async function archiveCmsSelection(db,actor,session,b){
 if(!b||!bulkKinds.has(b.kind)||b.action!=='archive')bad('Bulk archive is available only for articles, social links, doctors and facilities.');
 const {kind,ids}=b;
 if(!Array.isArray(ids)||ids.length<1||ids.length>50||ids.some(id=>typeof id!=='string'||!key(id)||isVolumeFixture(id))||new Set(ids).size!==ids.length)bad('Select 1–50 distinct row IDs.');
 const selection=JSON.stringify(ids),active="json_extract(data,'$.active')=1";
 // The same predicate is checked in a write transaction and on the UPDATE itself.
 // Keep provider references, booking/claim snapshots, documents, and audit history intact.
 const blocked=kind==='facility'?`
  EXISTS(SELECT 1 FROM records d WHERE d.kind='doctor' AND json_extract(d.data,'$.active')=1 AND json_extract(d.data,'$.facility')=t.id)
  OR EXISTS(SELECT 1 FROM records m JOIN accounts a ON a.id=m.id WHERE m.kind='manager' AND a.active=1 AND a.role='facility' AND json_extract(m.data,'$.facility')=t.id)
  OR EXISTS(SELECT 1 FROM bookings b LEFT JOIN slots s ON s.id=b.slot LEFT JOIN records d ON d.kind='doctor' AND d.id=s.doctor
   WHERE (b.state='Confirmed' OR json_extract(b.data,'$.claim')='Submitted')
   AND (json_extract(b.data,'$.facility')=t.id OR json_extract(d.data,'$.facility')=t.id))`:kind==='doctor'?`
  EXISTS(SELECT 1 FROM bookings b LEFT JOIN slots s ON s.id=b.slot WHERE (b.state='Confirmed' OR json_extract(b.data,'$.claim')='Submitted')
   AND (json_extract(b.data,'$.doctor')=t.id OR s.doctor=t.id))`:'0';
 const verdict=`WITH picked AS (SELECT value AS id FROM json_each(?)), target AS (
  SELECT r.id,r.data FROM picked p JOIN records r ON r.kind=? AND r.id=p.id
 ) SELECT CASE
  WHEN NOT EXISTS(SELECT 1 FROM accounts a JOIN sessions s ON s.account_id=a.id
                  WHERE a.id=? AND a.role='admin' AND a.active=1 AND s.token=? AND s.expires>?) THEN 'unauthorized'
  WHEN (SELECT count(*) FROM target)<>(SELECT count(*) FROM picked) THEN 'missing'
  WHEN EXISTS(SELECT 1 FROM target t WHERE json_extract(t.data,'$.active')=1 AND (${blocked})) THEN 'blocked'
  ELSE 'ok' END AS result`;
 const args=[selection,kind,actor.id,session,Date.now()];
 const selectedActive=`kind=? AND id IN (SELECT value FROM json_each(?)) AND ${active}`;
 const [preflight,,update]=await db.batch([
  db.prepare(verdict).bind(...args),
  db.prepare(`INSERT INTO audit SELECT ?,?,?,?,? WHERE (${verdict})='ok'
   AND EXISTS(SELECT 1 FROM records WHERE ${selectedActive})`)
    .bind(uid(),actor.id,'archived '+kind+' selection',selection,new Date().toISOString(),...args,kind,selection),
  db.prepare(`UPDATE records SET data=json_set(data,'$.active',json('false'))
   WHERE ${selectedActive} AND (${verdict})='ok'`).bind(kind,selection,...args)
 ]);
 const result=preflight.results[0]?.result;
 if(result==='unauthorized')bad('Admin session expired. Sign in again.',401);
 if(result==='missing')bad('One or more selected records no longer exist. Refresh and try again.',404);
 if(result==='blocked')bad(kind==='facility'?'Cannot archive selection: one or more facilities have active doctors, active managers, or open reservations or claims.':'Cannot archive selection: one or more doctors have open reservations or claims.',409);
 if(result!=='ok')throw Error('Bulk archive preflight did not return a result.');
 return json({ok:true,archived:Number(update.meta.changes)});
}
const template={report:'UNICARE FICTIONAL DEMO REPORT\nSample visit entry. No patient information.\n',lab:'UNICARE FICTIONAL DEMO LAB\nSample values: 13.1 and 13.6 g/dL. Not clinical data.\n',credential:'UNICARE FICTIONAL DEMO CREDENTIAL\nSample doctor document. No real credentials.\n'};
const accounts=[
 ['demo-admin','admin','UniCare Demo Admin'],
 ['demo-insurance','insurer','Demo Insurance Reviewer'],
 ['demo-patient','patient','Demo Patient One'],
 ['demo-doctor','doctor','Dr. Mara Sample']
];
const sessionCookie=(v,age)=>'uc_session='+v+'; HttpOnly; Secure; SameSite=Strict; Path=/'+(age===undefined?'':'; Max-Age='+age);
const SESSION_SECONDS=4*60*60, REMEMBER_SECONDS=30*24*60*60;
const masters=['facility','doctor','insurer','article','page','social','crm-news'];
let seeded;
function catalogSeed(){
 const a=initialProviders.map((p,i)=>({id:p.id,kind:'facility',data:{...p,...facilityDetails[p.id],active:true}}));
 const docs=a.flatMap(({id,data},i)=>[0,1].map((k)=>({id:'DR'+(2*i+k+1),kind:'doctor',data:{display:i===0&&k===0?'Dr. Mara Sample':'Dr. '+['Samir','Rana','Nadia','Adam','Maya','Nour','Karim','Salma','Youssef','Mariam'][i]+' '+(k?'Cedar':'Reed'),facility:id,specialty:data.specialty,bio:'Fictional clinician profile for the UniCare demo.',active:true,account:i===0&&k===0?'demo-doctor':''}})));
 const insurers=initialPlans.map((plan,i)=>({id:String(i),kind:'insurer',data:{name:['Blue Nile Demo Insurance','Golden Delta Demo Assurance','Family Bridge Demo Health'][i],plan,active:true}}));
 const pages=[['home','Find care. Know your coverage.','Search hospitals, clinics and doctors, then review your insurance before booking.'],['about','About UniCare','UniCare is a concept for connecting provider discovery, insurance and patient records across Egypt. This private site uses fictional data only.'],['contact','Contact UniCare','Select a sample topic to test the Contact Us workflow. Do not send real personal or medical information.']];
 return {a,docs,insurers,pages};
}
export function previewCatalog(withBodies=false){
 const {a,docs,insurers,pages}=catalogSeed();
 return {facilities:a.map(x=>({...x.data,id:x.id})),doctors:docs.map(x=>{const {account,...clean}=x.data;return {...clean,id:x.id}}),insurers:insurers.map(x=>({...x.data,id:x.id})),pages:pages.map(([id,title,body])=>({id,title,body,active:true})),articles:articles.map(({body,...a},i)=>presentArticle({...a,...(withBodies?{body}:{}),id:idForArticle(i)}))};
}
const idForArticle = i => 'A'+String(i+1).padStart(2,'0');
const editorialMarker = 'blog-review-2026-12-09';
async function stockArticle(id,row){
 const old=legacy[id];
 if(!old)return false;
 return await tokenKey(JSON.stringify([row.title,row.category,row.summary,row.body,row.source]))===old;
}
async function refreshEditorial(db){
 if(await entry(db,'internal',editorialMarker))return;
 const rows=(await db.prepare("SELECT id,data FROM records WHERE kind='article'").all()).results;
 const updates=(await Promise.all(rows.map(async r=>{
  const current=JSON.parse(r.data),next=articles[Number(r.id.slice(1))-1];
  if(!next||!await stockArticle(r.id,current))return null;
  return db.prepare("UPDATE records SET data=? WHERE kind='article' AND id=? AND data=?")
   .bind(JSON.stringify({...current,...next}),r.id,r.data);
 }))).filter(Boolean);
 for(let i=0;i<updates.length;i+=25)await db.batch(updates.slice(i,i+25));
 await save(db,'internal',editorialMarker,{date:'2026-12-09'});
}
const profileChoices={
 avatar:['Harbor','Sage','Coral','Indigo'],
 district:['Harbor district (sample)','Garden district (sample)'],
 contact:['Harbor desk · contact-a@example.invalid','Garden desk · contact-b@example.invalid'],
 emergency:['Sample caregiver A · emergency-a@example.invalid','Sample caregiver B · emergency-b@example.invalid'],
 ageBand:['Adult (sample)','Older adult (sample)'],
 allergies:['No allergies listed in example','Sample allergy flag'],
 medicines:['No medicines listed in example','Example medication review pending'],
 history:['No history listed in example','Sample follow-up visit'],
 qualification:['Demo medical degree','Demo specialty training'],
 credentialStatus:['Sample credential on file','Sample verification pending'],
 consultation:['On-site (sample)','Virtual (sample)'],
 status:['Active','Pending','Suspended'],
 period:['2026-01-01 / 2026-12-31','2027-01-01 / 2027-12-31'],
 plan:['0','1','2']
};
const patientKeys=['avatar','district','contact','emergency','ageBand','allergies','medicines','history','plan','status','period'];
const doctorKeys=['avatar','district','contact','qualification','credentialStatus','consultation'];
const clinicalKeys=['allergies','medicines','history'];
const coverageKeys=['plan','status','period'];
function allowedProfileKeys(role,admin){
 const keys=role==='doctor'?doctorKeys:patientKeys;
 return keys.filter(k=>admin?!clinicalKeys.includes(k):!coverageKeys.includes(k)&&k!=='credentialStatus');
}
async function migrateProfiles(db){
 if(await entry(db,'internal','sample-profiles-v1'))return;
 const insert=(id,role,values)=>db.prepare("INSERT OR IGNORE INTO records(kind,id,data) SELECT 'private-profile',id,? FROM accounts WHERE id=? AND role=?").bind(JSON.stringify(values),id,role);
 await db.batch([
  insert('demo-patient','patient',Object.fromEntries(patientKeys.map(k=>[k,k==='plan'?'1':profileChoices[k][0]]))),
  insert('demo-doctor','doctor',Object.fromEntries(doctorKeys.map(k=>[k,k==='avatar'?'Sage':profileChoices[k][0]]))),
  db.prepare("INSERT OR IGNORE INTO documents SELECT 'seed-doctor-credential',id,'credential','Sample professional credential',?,? FROM accounts WHERE id='demo-doctor' AND role='doctor'").bind(template.credential,new Date().toISOString()),
  db.prepare("INSERT OR IGNORE INTO records VALUES ('internal','sample-profiles-v1','{}')")
 ]);
}
async function assignedCoverage(db,target,record){
 if(!record.plan)return null;
 const insurer=await entry(db,'insurer',record.plan);
 const [start,end]=(record.period||'').split(' / '),today=new Date().toISOString().slice(0,10);
 const status=!insurer?.active?'Plan unavailable':!start?'Dates pending':today<start?'Upcoming':today>end?'Expired':record.status||'Pending';
 return {company:insurer?.name||'Unavailable',plan:insurer?.plan||'Unavailable',status,start,end,
  member:'SAMPLE-'+(await tokenKey('demo-membership:'+target.id)).slice(0,8).toUpperCase(),
  benefit:'Listed in-network appointment: estimated 80% plan share; 20% patient share.',
  limit:'Estimate covers one listed consultation. No annual benefit balance is tracked.',
  exclusions:'Tests, medicines, procedures and real claims are outside the demo.',
  preapproval:'Required for facilities flagged for prior approval.',
  outside:'Full facility fee plus the facility’s displayed sample surcharge, or choose self-pay.'};
}
async function privateDetail(db,target,admin){
 const stored=await entry(db,'private-profile',target.id)||{};
 const editable=isVolumeFixture(target.id)?[]:allowedProfileKeys(target.role,admin);
 const keys=(target.role==='doctor'?doctorKeys:patientKeys).filter(k=>!admin||!clinicalKeys.includes(k));
 const values=Object.fromEntries(keys.map(k=>[k,stored[k]||'']));
 if(!values.avatar)values.avatar=profileChoices.avatar[parseInt((await tokenKey(target.id)).slice(0,2),16)%4];
 const docs=await db.prepare('SELECT id,name,template,created FROM documents WHERE account=? ORDER BY created DESC').bind(target.id).all();
 const doctors=target.role==='doctor'?(await list(db,'doctor')).filter(d=>d.account===target.id):[];
 const facilities=doctors.length?await list(db,'facility'):[];
 const affiliations=await Promise.all(doctors.map(async d=>{
  const next=await db.prepare("SELECT date,time FROM slots WHERE doctor=? AND date>=? AND NOT EXISTS(SELECT 1 FROM records WHERE kind='blocked-slot' AND id=slots.id) AND NOT EXISTS(SELECT 1 FROM bookings WHERE slot=slots.id AND state<>'Cancelled') ORDER BY date,time LIMIT 1").bind(d.id,new Date().toISOString().slice(0,10)).first();
  return {specialty:d.specialty,facility:facilities.find(f=>f.id===d.facility)?.name||'Unavailable',next:next?next.date+' · '+next.time+' Cairo local time':'No upcoming openings'};
 }));
 return {display:target.display,role:target.role,values,editable,choices:profileChoices,affiliations,coverage:target.role==='patient'?await assignedCoverage(db,target,stored):null,
 documents:docs.results.map(d=>admin?{name:d.name,template:d.template,created:d.created}:d)};
}

// Append reviewed stock records without overwriting a CMS record, including hidden ones.
export async function insertNewEditorial(db){
 const additions=articles.slice(50).map((a,i)=>db.prepare(
  "INSERT INTO records(kind,id,data) VALUES ('article',?,?) ON CONFLICT(kind,id) DO NOTHING"
 ).bind(idForArticle(i+50),JSON.stringify({...a,active:true})));
 for(let i=0;i<additions.length;i+=25)await db.batch(additions.slice(i,i+25));
}
async function seed(db,env){
 if(await entry(db,'internal','seed-v2')){await refreshEditorial(db);await insertNewEditorial(db);return;}
 const {a,docs,insurers,pages}=catalogSeed();
 const keys=[...a,...docs,...insurers,...articles.map((x,i)=>({id:'A'+String(i+1).padStart(2,'0'),kind:'article',data:{...x,active:true}})),...pages.map(([id,title,body])=>({id,kind:'page',data:{title,body,active:true}}))];
 for(let i=0;i<keys.length;i+=35)await db.batch(keys.slice(i,i+35).map(x=>db.prepare('INSERT OR IGNORE INTO records VALUES (?,?,?)').bind(x.kind,x.id,JSON.stringify(x.data))));
 for(const [id,role,display] of accounts){const pw=role==='admin'?env.UNICARE_ADMIN_PASSWORD:env.UNICARE_TEST_PASSWORD;if(typeof pw!=='string'||pw.length<16)continue;const salt=uid();await db.prepare('INSERT OR IGNORE INTO accounts(id,username,role,display,salt,secret,lookup) VALUES (?,?,?,?,?,?,?)').bind(id,id,role,display,salt,await hash(pw,salt),0).run()}
 const first=Date.now()+86400000;
 const batch=[];
 for(const d of docs)for(let day=0;day<4;day++)for(const y of ['09:00','10:30','13:00']){
 const date=new Date(first+day*86400000).toISOString().slice(0,10);batch.push(db.prepare('INSERT OR IGNORE INTO slots VALUES (?,?,?,?)').bind(d.id+'_'+date+'_'+y,d.id,date,y));}
 for(let i=0;i<batch.length;i+=45)await db.batch(batch.slice(i,i+45));
 await db.prepare('INSERT OR IGNORE INTO documents VALUES (?,?,?,?,?,?)').bind('seed-doc','demo-patient','report','Sample Visit Report',template.report,new Date().toISOString()).run();
 await save(db,'internal','seed-v2',{finished:true});
 await refreshEditorial(db);
}
export function quote(f,insurer,p){
 const fee=Number(f.fee);if(!Number.isFinite(fee)||fee<0)return null;
 if(!insurer)return {status:'Self-pay',base:fee,extra:0,patient:fee,plan:'Self-pay',approval:'Not required'};
 const match=Array.isArray(f.net)&&f.net.includes(Number(insurer.id));
 if(!match)return {status:'Out of network',base:fee,extra:f.outFee??120,patient:fee+(f.outFee??120),plan:insurer.plan,approval:'Not applicable'};
 const part=(Math.round(fee*100)-Math.round(Math.round(fee*100)*.8))/100;
 return {status:f.prior?'Preauthorization required':'In network',base:fee,extra:0,patient:part,plan:insurer.plan,approval:f.prior?'Pending':'Not required'};
}
const cairoNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
const crmNewsSeed=[
 ['01-records','CRM update','Manage records without leaving the table','Search and sort records, export a selection to Excel, or open an editor directly from the table.','Open the directory','facility','A02','Hands hold printed pages for review'],
 ['02-reservations','Reservations','Review a booking and its financials','Check sample payments, claims and reservation status together in the administration workspace.','Open reservations','claim','A04','Hands write an appointment on a paper calendar'],
 ['03-publishing','Editorial tools','Keep patient education up to date','Review, edit, and publish the articles that appear in the patient-facing medical blog.','Manage articles','article','A47','Hands write in an open notebook']
];
async function migrateCrmNews(db){
 const marker='crm-news-seed-v1';
 if(await entry(db,'internal',marker))return;
 await db.batch([
  ...crmNewsSeed.map(([id,tag,title,copy,cta,section,photo,alt])=>{
   const [,source]=blogPhotos[photo];
   return db.prepare("INSERT OR IGNORE INTO records(kind,id,data) VALUES ('crm-news',?,?)").bind(id,JSON.stringify({active:true,tag,title,copy,cta,section,image:'/blog-photos/'+photo+'.webp',alt,source}));
  }),
  db.prepare("INSERT OR IGNORE INTO records(kind,id,data) VALUES ('internal',?,'{}')").bind(marker)
 ]);
}
export async function referenceDirectory(db){
 const kind='reference-facility';
 const existing=await list(db,kind);
 if(existing.length===referenceFacilities.length)return existing;
 await db.prepare(`INSERT OR IGNORE INTO records(kind,id,data)
  SELECT 'reference-facility', json_extract(value,'$.id'), value FROM json_each(?)`)
  .bind(JSON.stringify(referenceFacilities)).run();
 return list(db,kind);
}
async function crmDashboard(db){
 const now=cairoNow(),today=now.slice(0,10);
 const {results}=await db.prepare(`
  WITH RECURSIVE days(day) AS (
   SELECT date(?) UNION ALL SELECT date(day,'+1 day') FROM days WHERE day<date(?,'+13 days')
  ), upcoming AS (
   SELECT s.date AS day, count(*) AS count FROM bookings b JOIN slots s ON s.id=b.slot
   WHERE b.state='Confirmed' AND s.date BETWEEN ? AND date(?,'+13 days') AND s.date||' '||s.time>=?
   GROUP BY s.date
  )
  SELECT 'upcoming' AS group_id, days.day AS label, coalesce(upcoming.count,0) AS count
   FROM days LEFT JOIN upcoming USING(day)
  UNION ALL SELECT 'reservation', CASE WHEN state IN ('Confirmed','Attended','Cancelled','No show') THEN state ELSE 'Other' END, count(*)
   FROM bookings GROUP BY 2
  UNION ALL SELECT 'claim', CASE json_extract(data,'$.claim') WHEN 'Submitted' THEN 'Submitted' WHEN 'Paid (demo)' THEN 'Paid (demo)' END, count(*)
   FROM bookings WHERE json_extract(data,'$.claim') IN ('Submitted','Paid (demo)') GROUP BY 2
  UNION ALL SELECT 'network', CASE json_extract(data,'$.type') WHEN 'Hospital' THEN 'Hospitals' WHEN 'Clinic' THEN 'Clinics' WHEN 'Laboratory' THEN 'Laboratories' ELSE 'Other' END, count(*)
   FROM records WHERE kind='facility' AND (json_extract(data,'$.active')=1 OR id GLOB 'qa-live-*') GROUP BY 2
  UNION ALL SELECT 'total', kind, count(*) FROM records
   WHERE kind IN ('facility','doctor','article') AND (json_extract(data,'$.active')=1 OR id GLOB 'qa-live-*') GROUP BY kind
  UNION ALL SELECT 'total','patient',count(*) FROM accounts WHERE role='patient' AND (active=1 OR id GLOB 'qa-live-*')
  UNION ALL SELECT 'sample','reservations',count(*) FROM bookings WHERE id GLOB 'qa-live-*'
  ORDER BY group_id,label
 `).bind(today,today,today,today,now).all();
 const group=id=>results.filter(x=>x.group_id===id).map(({label,count})=>({label,count:Number(count)}));
 const series=(id,labels)=>{
  const counts=new Map(group(id).map(x=>[x.label,x.count]));
  return labels.map(label=>({label,count:counts.get(label)??0})).filter(r=>r.label!=='Other'||r.count>0);
 };
 const news=(await list(db,'crm-news')).filter(r=>r.active===true).slice(0,8).map(({tag,title,copy,cta,section,image,alt,source})=>({tag,title,copy,cta,section,image,alt,source}));
 return {updatedAt:new Date().toISOString(),news,sampleReservations:Number(group('sample')[0]?.count??0),totals:Object.fromEntries(group('total').map(({label,count})=>[label,count])),
  upcoming:group('upcoming'),reservations:series('reservation',['Confirmed','Attended','Cancelled','No show','Other']),
  network:series('network',['Hospitals','Clinics','Laboratories','Other']),claims:series('claim',['Submitted','Paid (demo)'])};
}
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&new Date(s+'T12:00:00Z').toJSON()?.slice(0,10)===s;
const validTime=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const unblocked="NOT EXISTS(SELECT 1 FROM records WHERE kind='blocked-slot' AND id=slots.id)";
const sameVisitTime="busy.date=slots.date AND busy.time=slots.time AND (busy.doctor=slots.doctor OR (busy.clinician<>'' AND busy.clinician=(SELECT json_extract(data,'$.account') FROM records WHERE kind='doctor' AND id=slots.doctor)))";
const unbooked='NOT EXISTS(SELECT 1 FROM occupied_visit_times busy WHERE '+sameVisitTime+')';
function receipt(p,state){
 if(p.receipt)return p.receipt;
 const base=Math.round(Number(p.base||0)*100),extra=Math.round(Number(p.extra||0)*100),due=Math.round(Number(p.patient||0)*100);
 return {currency:'EGP',base,extra,due,insurer:Math.max(0,base+extra-due),percent:null,eligible:null,at:null,legacy:true};
}
function financial(p,state){
 const q=receipt(p,state),entries=p.entries||[];
 const paid=entries.reduce((sum,e)=>sum+e.amount,0),target=['Cancelled','No show'].includes(state)?0:q.due;
 return {paid,target,balance:target-paid,status:paid>target?'Refund due':paid>0?'Settled':target===0?(entries.length?'Refunded':'Void'):'Outstanding'};
}
async function reservationQuote(db,patient,b){
 const slot=await db.prepare('SELECT * FROM slots WHERE id=? AND '+unblocked).bind(b.slot||'').first();
 if(!slot||slot.date+' '+slot.time<=cairoNow())bad('Choose a future open slot.');
 const doctor=await entry(db,'doctor',slot.doctor),facility=doctor&&await entry(db,'facility',doctor.facility);
 if(!doctor?.active||!facility?.active||isVolumeFixture(doctor.id)||isVolumeFixture(facility.id))bad('Provider unavailable.');
 let insurer=null,policy=null;
 if(b.plan!=='self'){
  policy=await entry(db,'private-profile',patient);
  insurer=await entry(db,'insurer',b.plan||'');
  const [start,end]=(policy?.period||'').split(' / ');
  const member='SAMPLE-'+(await tokenKey('demo-membership:'+patient)).slice(0,8).toUpperCase();
  if(!insurer?.active||policy?.plan!==b.plan||policy.status!=='Active'||!start||!end||slot.date<start||slot.date>end||(typeof b.member==='string'?b.member.trim().toUpperCase():'')!==member)bad('The selected policy could not be verified for this appointment.');
 }
 const q=quote(facility,insurer);
 if(!q)bad('Facility price unavailable.');
 const base=Math.round(q.base*100),extra=Math.round(q.extra*100),percent=insurer&&q.status!=='Out of network'?80:0;
 const eligible=percent?base:0,contribution=Math.round(eligible*percent/100),due=base+extra-contribution;
 const snap={currency:'EGP',base,extra,eligible,percent,insurer:contribution,due};
 const version=await tokenKey(JSON.stringify([slot.id,doctor.id,facility.id,b.plan,q.plan,q.status,q.approval,snap]));
 return {slot,doctor,facility,q:{...q,patient:due/100,receipt:snap,version},policy};
}
// Review rights are assigned explicitly to one synthetic plan. Keep the
// check in the reservation read/write statement, not only in application code.
const insuranceReviewScope=plan=>`EXISTS(SELECT 1 FROM records reviewer
 JOIN accounts actor ON actor.id=reviewer.id AND actor.active=1 AND actor.role='insurer'
 JOIN sessions session ON session.account_id=actor.id AND session.token=? AND session.expires>?
 JOIN records policy ON policy.kind='insurer' AND policy.id=json_extract(reviewer.data,'$.plan') AND json_extract(policy.data,'$.active')=1
 WHERE reviewer.kind='insurance-reviewer' AND reviewer.id=? AND policy.id=${plan})`;
async function insuranceReviewArgs(req,a){return [await tokenKey(cookie(req)),Date.now(),a.id];}
// Reviewer workflows are for the seeded demo account only, even when another booking uses the same plan.
const insurerBookingScope="bookings.patient='demo-patient' AND id NOT GLOB 'qa-live-*' AND json_extract(data,'$.status') IN ('In network','Preauthorization required') AND "+insuranceReviewScope("json_extract(bookings.data,'$.planId')");
async function bookingScope(db,a,p,patient){
 if(a.role==='admin')return true;
 if(a.role==='patient')return patient===a.id;
 if(a.role==='doctor')return (await entry(db,'doctor',p.doctor))?.account===a.id;
 if(a.role==='facility')return (await entry(db,'manager',a.id))?.facility===p.facility;
 return false;
}
function permittedActions(a,r,p){
 const role=a.role,state=r.state,f=financial(p,state),actions=[];
 const staff=['admin','facility','doctor'].includes(role);
 if(state==='Confirmed'){
  if((role==='patient'||staff)&&p.date+' '+p.time>cairoNow())actions.push('cancel','reschedule');
  if(staff&&p.date+' '+p.time<=cairoNow()){
   actions.push('no-show');if(['Approved','Not required','Not applicable'].includes(p.approval))actions.push('attend');
  }
  if(['admin','insurer'].includes(role)&&p.approval==='Pending')actions.push('approve','deny');
 }
 if(state==='Attended'&&staff&&p.claim==='Not submitted'&&!['Self-pay','Out of network'].includes(p.status))actions.push('claim');
 if(['admin','insurer'].includes(role)&&p.claim==='Submitted')actions.push('settle');
 if(role==='admin'&&f.balance>0)actions.push('collect');
 if(role==='admin'&&f.balance<0)actions.push('refund');
 return actions;
}

const rowJSON=x=>({...JSON.parse(x.data),coverageStatus:JSON.parse(x.data).status,id:x.id,status:x.state});
const PAGE_META={
 '/':['UniCare','Explore hospital and clinic listings, appointment booking, medical insurance and personal health records in the private UniCare Egypt demo.'],
 '/about':['About UniCare','Learn how UniCare brings provider search, insurance navigation, appointment booking and personal health records together in Egypt.'],
 '/contact':['Contact Us','Contact the UniCare team or try the sample enquiry workflow. Please do not send private or medical information.'],
 '/directory':['Provider Directory','Search the UniCare demo directory by facility, doctor, governorate or specialty. All entries are fictional.'],
 '/hospitals':['Hospitals','Browse fictional Egyptian hospitals, explore their facilities and see sample doctors and booking calendars.'],
 '/clinics':['Clinics','Explore fictional clinics in Egypt by region and specialty, view doctors and choose an available sample appointment.'],
 '/insurance':['Medical Insurance','Browse sample insurers and plans, check eligibility, and understand the difference between in-network and out-of-network fees.'],
 '/blog':['Medical Blog','Explore sourced patient education articles on appointments, insurance literacy, health records and navigating care.'],
 '/bookings':['My Reservations','Sign in to your private UniCare demo account to track sample reservations.'],
 '/profile':['My Profile','Sign in to view your private UniCare demo profile and sample documents.'],
 '/health':['My Health Record','Explore sample health record workflows and consent controls. No real records are accepted.'],
 '/reset-password':['Password Recovery','Verify a recovery email to reset your UniCare password.'],
 '/login':['Sign In','Sign in with a fictional test account to try the private UniCare demo.'],
 '/register':['Create a Demo Account','Register a fictional patient or doctor account. No real names, emails or IDs are needed.'],
 '/cms':['Admin CMS','Private content administration for the UniCare demo.']
};
const SOCIAL_HOSTS={Facebook:['facebook.com','www.facebook.com'],Instagram:['instagram.com','www.instagram.com'],LinkedIn:['linkedin.com','www.linkedin.com'],YouTube:['youtube.com','www.youtube.com'],X:['x.com','www.x.com'],TikTok:['tiktok.com','www.tiktok.com']};
function socialUrl(network,raw){try{const url=new URL(raw);const ok=Object.hasOwn(SOCIAL_HOSTS,network)&&SOCIAL_HOSTS[network].includes(url.hostname)&&url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&url.pathname.split('/').some(Boolean);return ok?url.href:null}catch{return null}}
const socialMarks={
 Facebook:'<path fill="currentColor" d="M14 21v-8h2.7l.4-3H14V8.2c0-.85.25-1.45 1.5-1.45H17V4.06A20 20 0 0 0 14.7 4C12.3 4 11 5.5 11 8v2H8.5v3H11v8Z"/>',
 Instagram:'<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="17.4" cy="6.7" r="1" fill="currentColor"/>',
 X:'<path fill="currentColor" d="M17.5 3h3L14 10.4 21.6 21h-6l-4.7-6.5L5.2 21H2.1l7.3-8.4L2 3h6.1l4.2 5.9L17.5 3Zm-1 16h1.7L7 4.8H5.2L16.5 19Z"/>',
 LinkedIn:'<path fill="currentColor" d="M4 9h3v11H4zm1.5-5A1.8 1.8 0 1 1 5.5 7.6a1.8 1.8 0 0 1 0-3.6zM10 9h2.9v1.5h.1a3.3 3.3 0 0 1 2.9-1.7c3.2 0 4 1.8 4 4.5V20h-3v-6c0-1.4-.4-2.4-1.8-2.4-1.5 0-2.1 1-2.1 2.4v6h-3z"/>',
 YouTube:'<rect x="3" y="6" width="18" height="12" rx="4" fill="none" stroke="currentColor" stroke-width="1.5"/><path fill="currentColor" d="m10 9 5 3-5 3z"/>',
 TikTok:'<path d="M14 3v11a4.5 4.5 0 1 1-4.5-4.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M14 4c1 3 2.5 4.5 6 4.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'
};
const ARROW_SOCIAL={"Facebook":"https://www.facebook.com/arrowbsolutions/","Instagram":"https://www.instagram.com/arrowbsolutions/","LinkedIn":"https://www.linkedin.com/company/arrowbsolutions/","TikTok":"https://www.tiktok.com/@arrowbsolutions","X":"https://x.com/arrowbsolutions"};
const socialIcons=(profiles,label)=>'<ul class="uc-social-icons" aria-label="'+escapeHTML(label)+'">'+profiles.map(([network,url])=>{
 const name=escapeHTML(network),icon='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+socialMarks[network]+'</svg>';
 return '<li><a class="uc-social-icon" href="'+escapeHTML(url)+'" aria-label="'+name+'" title="'+name+'" target="_blank" rel="noopener noreferrer">'+icon+'</a></li>';
}).join('')+'</ul>';
const footerSocial=(rows,arabic)=>{
 const arrow=Object.entries(ARROW_SOCIAL);
 const isArrowUrl=(network,url)=>Object.hasOwn(ARROW_SOCIAL,network)&&url.replace(/\/$/,'')===ARROW_SOCIAL[network].replace(/\/$/,'');
 const own=new Map(rows.filter(x=>x.active).map(x=>[x.network,socialUrl(x.network,x.url)]).filter(([network,url])=>url&&!isArrowUrl(network,url)));
 const heading=arabic?'تابع آرو سوليوشنز':'Follow Arrow Solutions';
 const ownHeading=arabic?'تابع يوني كير':'Follow UniCare';
 return (own.size?'<h3>'+ownHeading+'</h3>'+socialIcons([...own],ownHeading):'')+'<h3>'+heading+'</h3>'+socialIcons(arrow,heading);
};
const escapeHTML=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const from64=a=>Uint8Array.from(atob(a),c=>c.charCodeAt(0));
// Replace only the original editorial artwork, never CMS-authored records or custom covers.
function presentArticle(a){
 const photo=Object.hasOwn(blogPhotos,a.id)?blogPhotos[a.id]:null;
 const reference=reviewedArticles.get(a.id);
 if(!photo||a.title!==reference?.title||a.image!=='/blog-images/'+a.id+'.svg')return a;
 const [imageAlt,imageSource]=photo;
 return {...a,image:'/blog-photos/'+a.id+'.webp',imageAlt,imageSource};
}
const photoSource=u=>/^https:\/\/www\.pexels\.com\/photo\/[a-z0-9-]+-\d+\/$/.test(u??'')?u:'';
const articleFigure=article=>{
 const a=presentArticle(article);
 if(!/^\/(?:blog-images\/A\d{2}\.svg|blog-photos\/A\d{2,6}\.webp)$/.test(a.image??''))return '';
 const src=photoSource(a.imageSource);
 return '<figure class="article-figure"><img src="'+escapeHTML(a.image)+'" alt="'+escapeHTML(a.imageAlt??'')+'" width="960" height="540" fetchpriority="high">'+
  (src?'<figcaption>Illustrative stock photo · <a href="'+escapeHTML(src)+'" rel="noopener noreferrer">Pexels</a></figcaption>':'')+'</figure>';
};
const staticArticle=a=>{
 const link=/^https:\/\//.test(a.source??'')?'<p><a href="'+escapeHTML(a.source)+'" rel="noopener noreferrer">Read the primary source</a></p>':'';
 return '<section class="shell section"><article class="panel article-reading">'+articleFigure(a)+String(a.body??'').split(/\n+/).filter(Boolean).map(x=>'<p>'+escapeHTML(x)+'</p>').join('')+link+'</article></section>';
};

export const canonicalOrigin='https://www.unicareegy.com';
const publicPages=['/','/about','/blog'];
// Only the editorial source collection is eligible for discovery. CMS-only
// drafts/edits do not become indexable by using a public-looking record ID.
const reviewedArticles=new Map(articles.map((a,i)=>['A'+String(i+1).padStart(2,'0'),a]));
const reviewedFields=['title','summary','body','source','image','imageAlt','imageSource'];
function matchesEditorialReview(a){
 const approved=reviewedArticles.get(a?.id);
 return !!(a?.active&&approved&&/^https:\/\//.test(approved.source??'')&&reviewedFields.every(k=>approved[k]===a[k]));
}
async function approvedArticles(db){
 if(!db) return [...reviewedArticles].map(([id,a])=>({...a,id,active:true})).filter(matchesEditorialReview);
 const ids=[...reviewedArticles.keys()];
 if(!ids.length)return [];
 const rows=[];
 for(let i=0;i<ids.length;i+=80){
  const group=ids.slice(i,i+80);
  rows.push(...(await db.prepare("SELECT id,data FROM records WHERE kind='article' AND id IN ("+group.map(()=>'?').join(',')+") ORDER BY id").bind(...group).all()).results);
 }
 return rows.flatMap(r=>{try{const a={...JSON.parse(r.data),id:r.id};return matchesEditorialReview(a)?[a]:[]}catch{return []}});
}

const HTML_HEADERS={'content-type':'text/html; charset=utf-8','x-robots-tag':'noindex, nofollow','cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'"};
const PRIVATE_PAGES=new Set(["/login","/register","/reset-password","/profile","/health","/bookings","/cms"]);
async function sitePage(u,env){
 const assets=env.ASSETS??(typeof ASSETS==='undefined'?{}:ASSETS);
 const raw=u.pathname,arabic=isArabicPath(raw);
 const localRaw=stripLocalePath(raw);
 const production=env.PRODUCTION===true && u.origin===canonicalOrigin;
 if(raw==='/robots.txt'){
  const rules=production?'Allow: /\nDisallow: /api/\nSitemap: '+canonicalOrigin+'/sitemap.xml':'Disallow: /';
  return new Response('User-agent: *\n'+rules+'\n',{headers:{'content-type':'text/plain; charset=utf-8'}});
 }
 if(raw==='/sitemap.xml'){
  if(!production)return new Response('Page not found.',{status:404,headers:{'x-robots-tag':'noindex'}});
  let vetted;
  try{vetted=await approvedArticles(env.DB);}
  catch{return new Response('Sitemap temporarily unavailable.',{status:503,headers:{'x-robots-tag':'noindex','cache-control':'no-store'}});}
  const paths=[...publicPages,...ucArabicIndexedPaths.map(p=>ucareLocaleHref(p,'ar')),...vetted.map(a=>'/article/'+a.id)];
  const urls=paths.map(path=>'<url><loc>'+canonicalOrigin+escapeHTML(path)+'</loc></url>').join('');
  return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls+'</urlset>',{headers:{'content-type':'application/xml; charset=utf-8'}});
 }
 if(raw!=='/index.html'&&assets[raw]){
  const [type,a]=assets[raw];
  return new Response(from64(a),{headers:{'content-type':type,'cache-control':raw.startsWith('/favicon')||raw==='/apple-touch-icon.png'?'public, max-age=3600':raw.startsWith('/blog-photos/')?'public, max-age=86400':'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
 }
 const path=raw==='/index.html'?'/':localRaw.replace(/\/$/,'')||'/';
 const found=path.match(/^\/(facility|doctor|article)\/([A-Za-z0-9_-]{1,64})$/);
 if(found&&['facility','doctor'].includes(found[1])&&isVolumeFixture(found[2]))return new Response('Page not found.',{status:404,headers:{'x-robots-tag':'noindex','cache-control':'no-store'}});
 if(!found&&!Object.hasOwn(PAGE_META,path))return new Response('Page not found.',{status:404,headers:{'x-robots-tag':'noindex'}});
 if(arabic&&(path==='/cms'||found?.[1]==='article'))return new Response(null,{status:308,headers:{location:path+u.search,'x-robots-tag':'noindex',...(PRIVATE_PAGES.has(path)?{'cache-control':'private, no-store'}:{})}});
 if(arabic&&raw!==ucareLocaleHref(path,'ar'))return new Response(null,{status:308,headers:{location:ucareLocaleHref(path,'ar')+u.search,...(PRIVATE_PAGES.has(path)?{'cache-control':'private, no-store'}:{})}});
 const db=env.DB,origin=env.PRODUCTION===true?canonicalOrigin:u.origin,canonical=origin+ucareLocaleHref(path,arabic?'ar':'en'),ogType=found?.[1]==='article'?'article':'website';
 let [heading,description]=PAGE_META[path]??['UniCare directory listing','Explore fictional provider details and patient resources.'];
 let status=200,content='',social=[],reviewedArticle=false,blogReady=false;
 if(!db&&found?.[1]==='article'){
  const current=reviewedArticles.get(found[2]);
  const a=current?{...current,id:found[2],active:true}:null;
  if(!a){status=404;heading='Page not found';description='This UniCare article is unavailable.';}
  else{heading=a.title;description=a.summary;content=staticArticle(a);reviewedArticle=matchesEditorialReview(a);}
 }
 if(db){
  try {
   const query=found?entry(db,found[1],found[2]):['/','/about','/contact'].includes(path)?entry(db,'page',path==='/'?'home':path.slice(1)):Promise.resolve(null);
   const [current,socialRows]=await Promise.all([query,list(db,'social')]);social=socialRows;
   if(found&&!current?.active){heading='Page not found';description='This UniCare page or listing is unavailable.';status=404}
   else if(current?.active){
    if(path!=='/')heading=current.title||current.name||current.display||heading;
    description=current.summary||current.description||current.bio||current.body||description;
    if(found?.[1]==='article'){content=staticArticle(current);reviewedArticle=matchesEditorialReview(current);}
   }
  }catch(e){console.error('Public page metadata lookup failed',e.message);}
 }
 if(!content&&status===200&&path==='/'){
   content='<section class="shell section"><div class="head-row"><div><p class="eyebrow">Care navigation for Egypt</p><h2>Everything in one place</h2></div></div><div class="grid">'+[
    ['/hospitals','Explore hospitals','Browse the sample directory by location and department, then open a facility to see its specialties and doctors.'],
    ['/clinics','Browse clinics','Look up outpatient services and compare locations before you request an appointment.'],
    ['/insurance','Understand coverage','Learn the difference between a booking and insurance approval, and how provider networks affect what you pay.'],
    ['/blog','Read patient education guides','Find sourced guidance on preparing for appointments, understanding health records and navigating care in Egypt.']
   ].map(([url,label,copy])=>'<article class="panel"><h3><a href="'+url+'">'+label+'</a></h3><p>'+copy+'</p></article>').join('')+'</div></section>';
 }
 if(!content&&status===200&&path==='/about'){
   content='<section class="shell section"><div class="two"><article class="panel"><h2>How UniCare helps</h2><p>Browse sample hospitals and clinics, review doctor availability, and see how a sample plan could affect costs before booking.</p><p><a href="/directory">Explore the sample provider directory</a></p></article><article class="panel"><h2>Learn before you book</h2><p>UniCare’s patient education guides cover appointment preparation, health records and insurance. Sample providers and reservations are not referrals to real services.</p><p><a href="/blog">Read the patient education guides</a></p></article></div></section>';
 }
 if(!content&&status===200&&['/directory','/hospitals','/clinics','/blog'].includes(path)){
   let blogEntries=[];
   if(path==='/blog')try{const vetted=await approvedArticles(db);blogEntries=vetted.map(a=>['/article/'+a.id,a.title]);blogReady=true;}catch{}
   const entries=path==='/blog'?blogEntries:path==='/hospitals'||path==='/clinics'||path==='/directory'?initialProviders.filter(p=>path==='/directory'||p.type===(path==='/hospitals'?'Hospital':'Clinic')).slice(0,8).map(p=>['/facility/'+p.id,p.name]):[['/hospitals','Hospitals'],['/clinics','Clinics'],['/insurance','Medical Insurance'],['/blog','Medical Blog']];
   content='<section class="shell section"><ul class="server-links">'+entries.map(([url,label])=>'<li><a href="'+escapeHTML(url)+'">'+escapeHTML(label)+'</a></li>').join('')+'</ul></section>';
 }
 if(arabic){
  if(status!==200){heading='الصفحة غير متاحة';description='لم نجد هذه الصفحة أو البيانات المطلوبة.';}
  else if(Object.hasOwn(ucArabicMetadata,path)){[heading,description]=ucArabicMetadata[path];}
  else if(found){description=found[1]==='doctor'?'ملف طبيب تجريبي وعرض المواعيد. بيانات الطبيب معروضة باللغة الإنجليزية.':'تفاصيل منشأة تجريبية والأطباء المتاحون. بيانات المنشأة معروضة باللغة الإنجليزية.';}
  if(status===200){
   if(path==='/')content='<section class="shell section"><h2>كل ما تحتاجه في مكان واحد</h2><div class="grid">'+[
     ['/ar/hospitals','استكشف المستشفيات','تصفّح الدليل التجريبي حسب المكان والقسم، وتعرّف على تخصصات المنشأة والأطباء.'],
     ['/ar/clinics','تصفّح العيادات','ابحث عن الخدمات وقارن المواقع قبل طلب موعد تجريبي.'],
     ['/ar/insurance','افهم تغطية التأمين','تعرّف على الفرق بين حجز موعد وموافقة التأمين، وكيف تؤثر الشبكة في التكلفة.'],
     ['/ar/blog','أدلة التثقيف الصحي','اطّلع على مقالات باللغة الإنجليزية حول الاستعداد للمواعيد والسجلات الصحية.']
   ].map(([href,label,copy])=>'<article class="panel"><h3><a href="'+href+'">'+label+'</a></h3><p>'+copy+'</p></article>').join('')+'</div></section>';
   else if(path==='/about')content='<section class="shell section"><div class="two"><article class="panel"><h2>كيف يساعدك يوني كير؟</h2><p>استعرض المستشفيات والعيادات والأطباء التجريبيين، وتعرّف على أثر خطة التأمين في التكلفة قبل تجربة الحجز.</p><p><a href="/ar/directory">استكشف دليل مقدمي الرعاية</a></p></article><article class="panel"><h2>الاطلاع قبل الحجز</h2><p>ابدأ بأدلة التثقيف الصحي حول المواعيد والسجلات والتأمين. هذه النسخة التجريبية لا تقدّم إحالات أو حجوزات طبية حقيقية.</p><p><a href="/ar/blog">تصفح المدونة الطبية</a></p></article></div></section>';
   else if(path==='/blog')content='<section class="shell section"><p>المقالات المنشورة متاحة حاليًا باللغة الإنجليزية.</p>'+content.replace(/<ul class="server-links">/,'<ul class="server-links" lang="en" dir="ltr">').replace(/^<section class="shell section">/,'').replace(/<\/section>$/,'')+'</section>';
   else if(['/directory','/hospitals','/clinics'].includes(path))content=content.replace(/href="\/facility\//g,'href="/ar/facility/').replace(/<ul class="server-links">/,'<ul class="server-links" lang="en" dir="ltr">');
  }
 }
 const values={TITLE:escapeHTML(path==='/'&&!arabic?heading:heading+(arabic?' | يوني كير مصر':' | UniCare Egypt')),HEADING:escapeHTML(heading),DESCRIPTION:escapeHTML(String(description).replace(/\s+/g,' ').slice(0,170)),ORIGIN:escapeHTML(origin),CANONICAL:escapeHTML(canonical),OGTYPE:ogType,PAGE_CONTENT:content,SOCIAL:footerSocial(social,arabic),YEAR:new Date().getUTCFullYear()};
 const indexable=production && raw===ucareLocaleHref(path,arabic?'ar':'en') && !u.search && status===200 &&
   (arabic?ucArabicIndexedPaths.includes(path):(reviewedArticle || (publicPages.includes(raw) && (raw!=='/blog' || blogReady))));
 values.LANGUAGE_SWITCH=ucLanguageSwitch(path,arabic);
 values.LANGUAGE_ALTERNATES=indexable&&ucArabicIndexedPaths.includes(path)?
  [['en',path],['ar',ucareLocaleHref(path,'ar')],['x-default',path]].map(([l,p])=>'<link rel="alternate" hreflang="'+l+'" href="'+origin+p+'">').join(''):'';
 if(arabic&&status===200&&content)values.HEADING=escapeHTML(heading);
 values.PUBLIC_FALLBACK=status===200&&content&&(publicPages.includes(path)||found?.[1]==='article')?' data-public-fallback':'';
 values.ROBOTS=indexable?"index,follow":"noindex,nofollow";
 let template=new TextDecoder().decode(from64(assets['/index.html'][1]));
 if(arabic)template=ucArabicFooterAndNav(template).replace('<html lang="en"','<html lang="ar" dir="rtl"');
 const html=template.replace(/%%([A-Z_]+)%%/g,(_,k)=>values[k]??'');
 const headers={...HTML_HEADERS,"content-language":arabic?"ar":"en","x-robots-tag":indexable?"index, follow":"noindex, nofollow"};
 if(PRIVATE_PAGES.has(path)){
   headers['cache-control']='private, no-store';
   headers['content-security-policy']=HTML_HEADERS['content-security-policy'].replace("frame-ancestors 'self'","frame-ancestors 'none'");
   headers['x-frame-options']='DENY';
 }
 if(path==='/contact'&&production&&env.CONTACT_READY===true){
   headers['content-security-policy']=HTML_HEADERS['content-security-policy']
     .replace("script-src 'self'","script-src 'self' https://challenges.cloudflare.com")
     .replace("connect-src 'self'","connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com");
 }
 return new Response(html,{status,headers});
}

export const IMAGE_FILE_LIMIT=131072;
const imageStoreLimits=Object.freeze({'private-avatar':{count:128,bytes:8*1024*1024},'cms-public-cover':{count:64,bytes:6*1024*1024}});
async function storeImage(db,kind,id,mime,bytes,coverTarget){
 const quota=imageStoreLimits[kind],data=JSON.stringify({mime,data:encodeImage(bytes)});
 // At write time, an administrator may have archived or reclassified the target
 // while the uploaded bytes were streaming. Recheck in the atomic upsert.
 const coverGuard=coverTarget?` AND EXISTS (SELECT 1 FROM records AS target
   WHERE target.kind=? AND target.id=? AND json_extract(target.data,'$.active')=1
   AND (?='article' OR json_extract(target.data,'$.type')=?))`:'';
 const coverArgs=coverTarget?[coverTarget.kind,coverTarget.id,coverTarget.kind,coverTarget.type??null]:[];
 const result=await db.prepare(`INSERT INTO records(kind,id,data)
   SELECT ?,?,? WHERE (SELECT COUNT(*) FROM records WHERE kind=? AND id<>?) < ?
   AND (SELECT COALESCE(SUM(length(data)),0) FROM records WHERE kind=? AND id<>?) + length(?) <= ?${coverGuard}
   ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data`)
  .bind(kind,id,data,kind,id,quota.count,kind,id,data,quota.bytes,...coverArgs).run();
 if(result.meta.changes!==1)bad(coverTarget?'The record changed or the image storage limit was reached. Refresh the record and try again.':'Image storage limit reached. Remove an existing image and try again.',409);
}
export const liveImageUploadEnabled=(url,env,key)=>env.PRODUCTION===true&&url.origin===canonicalOrigin&&env[key]==='1';
const coverURL=(kind,id)=>'/api/cms-cover?kind='+kind+'&id='+encodeURIComponent(id);
const coverSet=async db=>new Set((await db.prepare("SELECT id FROM records WHERE kind='cms-public-cover'").all()).results.map(x=>x.id));
const applyCover=(kind,record,coverIds)=>{
 if(!coverIds.has(kind+':'+record.id))return record;
 const image=coverURL(kind,record.id);
 return kind==='article'?{...record,image,imageAlt:''}:{...record,gallery:[{src:image,alt:record.name},...(record.gallery??[])]};
};
async function readImageBytes(req,max){
 const reader=req.body?.getReader();
 if(!reader)bad('Choose a PNG or JPEG image.');
 const bytes=new Uint8Array(max);let length=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   if(length+value.length>max){await reader.cancel();bad('Choose an image up to 128 KB.',413);}
   bytes.set(value,length);length+=value.length;
  }
 }finally{reader.releaseLock();}
 return bytes.subarray(0,length);
}
function encodeImage(bytes){
 let encoded='';
 for(let start=0;start<bytes.length;start+=8192)encoded+=String.fromCharCode(...bytes.subarray(start,start+8192));
 return btoa(encoded);
}

export default {async scheduled(_event,env){await maintainProfileFileFixtures(env);},async fetch(req,env){
 const u=new URL(req.url), path=u.pathname,m=req.method;
 const loopback=!env.PRODUCTION&&['localhost','127.0.0.1','[::1]'].includes(u.hostname);
 const avatarEnabled=loopback&&env.PROFILE_AVATAR_FIXTURE==='1'||liveImageUploadEnabled(u,env,'PROFILE_AVATAR_LIVE');
 const avatarRoute=path==='/api/profile-avatar',coverRoute=path==='/api/cms-cover';
 const coverEnabled=loopback&&env.CMS_COVER_FIXTURE==='1'||liveImageUploadEnabled(u,env,'CMS_COVER_LIVE');
 if(coverRoute&&!coverEnabled)return json({error:'Not found.'},404);
 if(avatarRoute&&!avatarEnabled)return json({error:'Not found.'},404);
 if(!path.startsWith('/api/')){return sitePage(u,env);}
 if(path==='/api/template'&&m==='GET'){const k=u.searchParams.get('kind');if(!Object.hasOwn(template,k))return json({error:'Template not found.'},404);return new Response(template[k],{headers:{'content-type':'text/plain; charset=utf-8','content-disposition':'attachment; filename="unicare-demo-'+k+'.txt"','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'}});}
 try{
  if((path==='/api/profile-files'||path.startsWith('/api/profile-files/'))&&!profileFileEnabled(req,env))return json({error:'Not found.'},404);
  if(!env.DB)return json({error:'Database binding is unavailable.'},503);
  if(!['GET','POST'].includes(m))bad('Method not allowed.',405);
  if(m==='POST'&&req.headers.get('origin')&&req.headers.get('origin')!==u.origin)bad('Cross-site request rejected.',403);
  if(Number(req.headers.get('content-length')??'0')>(avatarRoute||coverRoute?IMAGE_FILE_LIMIT:path==='/api/profile-files'&&env.PROFILE_FILES_LIVE===true?3*1024*1024:24000))bad('Request is too large.',413);
  const db=env.DB;
  if(!seeded)seeded=seed(db,env).then(()=>migrateProfiles(db)).then(()=>migrateCrmNews(db)).catch(e=>{seeded=null;throw e});await seeded;
  const a=await auth(db,req);
  if(path==='/api/profile-files'||path.startsWith('/api/profile-files/'))return await profileFiles(req,{db,actor:a,env,reauth:()=>auth(db,req)});
  const require=(...roles)=>{if(!a)bad('Sign in with a demo account first.',401);if(!roles.includes(a.role))bad('This action needs a different demo role.',403);return a;};
  const body=()=>req.json().catch(()=>bad('Invalid request.'));
  if(path==='/api/password-recovery')return await handleAccountRecovery(req,{db,actor:a,hashPassword:hash,production:env.PRODUCTION,config:env.ACCOUNT_RECOVERY});
  const setSession=async (r,remember=false)=>{
   const tok=uid(),seconds=remember?REMEMBER_SECONDS:SESSION_SECONDS;
   // A concurrent password reset or account suspension must not mint a fresh session.
   const inserted=await db.prepare('INSERT INTO sessions(token,account_id,expires) SELECT ?,id,? FROM accounts WHERE id=? AND active=1 AND salt=? AND secret=?')
    .bind(await tokenKey(tok),Date.now()+seconds*1000,r.id,r.salt,r.secret).run();
   if(!inserted.meta.changes)bad('Account credentials changed. Please sign in again.',401);
   return json({user:safeUser(r)},200,{'set-cookie':sessionCookie(tok,remember?seconds:undefined)});
  };
  if(path==='/api/session'&&m==='GET')return json({user:a?safeUser(a):null});
  if(path==='/api/logout'&&m==='POST'){if(cookie(req))await db.prepare('DELETE FROM sessions WHERE token=?').bind(await tokenKey(cookie(req))).run();return json({ok:true},200,{'set-cookie':sessionCookie('',0)});}
  if(path==='/api/login'&&m==='POST'){
   const b=await body(),username=clean(b.username,48).toLowerCase(),pw=clean(b.password,100);
   const r=await db.prepare('SELECT * FROM accounts WHERE username=? AND active=1').bind(username).first();
   if(!r||isVolumeFixture(r.id)||await hash(pw,r.salt)!==r.secret)bad('Demo username or password is incorrect.',401);
   return setSession(r,b.remember===true);
  }
  if(path==='/api/register'&&m==='POST'){
   const b=await body(),name=clean(b.username,45).toLowerCase(),password=typeof b.password==='string'&&b.password.length<=100?b.password:'';
   if(!/^demo-[a-z][a-z0-9-]{2,30}$/.test(name)||!['patient','doctor'].includes(b.role))bad('Use a new demo- alias and select patient or doctor.');
   if(password.length<16)bad('Choose a unique demo password with at least 16 characters.');
   const exists=await db.prepare('SELECT id FROM accounts WHERE username=?').bind(name).first();if(exists)bad('That demo alias is already registered.',409);
   const salt=uid(),secret=await hash(password,salt),r={id:name,username:name,role:b.role,display:'Sample '+b.role+' '+name.slice(5),salt,secret};
   await db.prepare('INSERT INTO accounts(id,username,role,display,salt,secret) VALUES (?,?,?,?,?,?)').bind(r.id,name,b.role,r.display,r.salt,r.secret).run();
   return setSession(r);
  }
  if(coverRoute){
   const kind=u.searchParams.get('kind'),id=u.searchParams.get('id')||'';
   if(m==='POST'){require('admin');if(req.headers.get('origin')!==u.origin)bad('Cross-site request rejected.',403);}
   if(!['article','facility'].includes(kind)||!/^[A-Za-z0-9_-]{1,50}$/.test(id)||isVolumeFixture(id))bad('Record unavailable.',404);
   const record=await entry(db,kind,id);
   if(!record||kind==='facility'&&!['Hospital','Clinic'].includes(record.type))bad('Record unavailable.',404);
   const key=kind+':'+id;
   if(m==='GET'){
    if(!record.active)bad('Image unavailable.',404);
    const saved=await entry(db,'cms-public-cover',key);
    if(!saved)bad('Image unavailable.',404);
    return new Response(from64(saved.data),{headers:{'content-type':saved.mime,'cache-control':'no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'}});
   }
   if(req.headers.get('x-uc-cover-action')==='remove'){
    await db.prepare("DELETE FROM records WHERE kind='cms-public-cover' AND id=?").bind(key).run();
    await audit(db,a,'removed public cover',key);return json({ok:true});
   }
   if(!record.active||req.headers.get('x-uc-cover-action')!=='publish')bad('Publish the record before adding a public cover.',409);
   const surface=kind==='article'?'blog-image':record.type==='Hospital'?'hospital-image':'clinic-image';
   const content=await readImageBytes(req,IMAGE_FILE_LIMIT),mime=profileMediaUploadType(surface,req.headers.get('x-uc-cover-name'),content);
   if(!mime)bad('Choose a PNG or JPEG image with a matching file extension.',415);
   const current=await auth(db,req);
   if(current?.id!==a.id||current.role!=='admin')bad('Sign in again.',401);
   await storeImage(db,'cms-public-cover',key,mime,content,{kind,id,type:record.type});
   await audit(db,a,'published public cover',key);return json({ok:true},201);
  }
  if(path==='/api/catalog'&&m==='GET'){
   const [facilities,doctors,insurers,pages,blog]=await Promise.all(['facility','doctor','insurer','page','article'].map(k=>list(db,k)));
   const covers=coverEnabled?await coverSet(db):new Set();
   return json({facilities:facilities.filter(x=>x.active&&!isVolumeFixture(x.id)).map(x=>applyCover('facility',x,covers)),doctors:doctors.filter(x=>x.active&&!isVolumeFixture(x.id)).map(({account,...d})=>d),insurers:insurers.filter(x=>x.active),pages:pages.filter(x=>x.active),articles:blog.filter(x=>x.active).map(({body,...x})=>applyCover('article',presentArticle(x),covers))});
  }
  if(path==='/api/article'&&m==='GET'){const r=await entry(db,'article',u.searchParams.get('id'));if(!r?.active)bad('Article not found.',404);return json(applyCover('article',presentArticle(r),coverEnabled?await coverSet(db):new Set()));}
  if(path==='/api/availability'&&m==='GET'){
   const d=await entry(db,'doctor',u.searchParams.get('doctor'));if(!d?.active||isVolumeFixture(d.id))bad('Doctor unavailable.',404);
   const rr=await db.prepare("SELECT id,date,time FROM slots WHERE doctor=? AND date||' '||time>? AND "+unblocked+" AND "+unbooked+" ORDER BY date,time LIMIT 120").bind(d.id,cairoNow()).all();return json({slots:rr.results});
  }
  if(path==='/api/quote'&&m==='POST'){
   const b=await body(),f=await entry(db,'facility',b.facility),i=b.plan==='self'?null:await entry(db,'insurer',b.plan);
   if(!f?.active||isVolumeFixture(f.id)||(b.plan!=='self'&&!i?.active))bad('Pick a listed facility and plan.');return json(quote(f,i));
  }
  if(path==='/api/calendar'){
   require('doctor','admin');
   const b=m==='POST'?await body():Object.fromEntries(u.searchParams);
   const d=await entry(db,'doctor',b.doctor||'');
   if(!d?.active||(a.role==='doctor'&&a.id!==d.account))bad('Calendar unavailable.',403);
   if(m==='GET'){
    if(!validDay(b.date))bad('Select a calendar date.');
    const rr=await db.prepare("SELECT slots.id,slots.date,slots.time,busy.id AS reservation,CASE WHEN busy.id IS NOT NULL THEN 'Booked' WHEN block.id IS NOT NULL THEN 'Blocked' ELSE 'Available' END AS state FROM slots LEFT JOIN records block ON block.kind='blocked-slot' AND block.id=slots.id LEFT JOIN occupied_visit_times busy ON "+sameVisitTime+" WHERE slots.doctor=? AND slots.date BETWEEN ? AND date(?,'+6 days') ORDER BY slots.date,slots.time").bind(d.id,b.date,b.date).all();
    return json({slots:rr.results});
   }
   if(!['open','block'].includes(b.action)||!Array.isArray(b.dates)||!b.dates.length||b.dates.length>31||!validTime(b.time)||!b.dates.every(day=>validDay(day)&&day+' '+b.time>cairoNow()))bad('Choose future dates and a valid Cairo time.');
   const commands=[];
   for(const day of new Set(b.dates)){
    const id=d.id+'_'+day+'_'+b.time;
    commands.push(db.prepare('INSERT OR IGNORE INTO slots VALUES (?,?,?,?)').bind(id,d.id,day,b.time));
    commands.push(b.action==='open'?db.prepare("DELETE FROM records WHERE kind='blocked-slot' AND id=? AND EXISTS(SELECT 1 FROM slots WHERE id=? AND "+unbooked+")").bind(id,id):db.prepare("INSERT OR IGNORE INTO records SELECT 'blocked-slot',?,'{}' FROM slots WHERE id=? AND "+unbooked+"").bind(id,id));
   }
   await db.batch(commands);await audit(db,a,b.action+' calendar dates',d.id);return json({ok:true});
  }
  if(path==='/api/manager-setup'&&m==='POST'){
   require('admin');const b=await body(),f=await entry(db,'facility',b.facility||'');
   if(!f?.active||!/^demo-org-[a-z0-9-]{3,24}$/.test(b.username||''))bad('Choose a listed facility and a unique demo-org- alias.');
   const prior=await db.prepare('SELECT role FROM accounts WHERE id=?').bind(b.username).first();
   if(prior)bad('Choose an unused organization account alias.',409);
   const password=uid()+uid(),salt=uid(),digest=await hash(password,salt);
   const [created]=await db.batch([
    db.prepare(`INSERT INTO accounts(id,username,role,display,salt,secret)
      SELECT ?,?,'facility',?,?,? WHERE EXISTS(
       SELECT 1 FROM records WHERE kind='facility' AND id=? AND json_extract(data,'$.active')=1
      )`).bind(b.username,b.username,'Demo facility manager',salt,digest,f.id),
    db.prepare(`INSERT INTO records SELECT 'manager',?,? WHERE EXISTS(
      SELECT 1 FROM records WHERE kind='facility' AND id=? AND json_extract(data,'$.active')=1
     )`).bind(b.username,JSON.stringify({facility:f.id}),f.id)
   ]);
   if(!created.meta.changes)bad('Facility is no longer listed. Refresh and try again.',409);
   await audit(db,a,'created facility manager',f.id);return json({password},201);
  }
  if(path==='/api/facility-settings'){
   require('facility');const scope=await entry(db,'manager',a.id),f=scope&&await entry(db,'facility',scope.facility);
   if(!f?.active)bad('Facility assignment unavailable.',403);
   if(m==='GET')return json({name:f.name,net:f.net||[],outFee:f.outFee??120});
   const b=await body();if(!Array.isArray(b.net)||!b.net.every(n=>[0,1,2].includes(n))||!Number.isSafeInteger(b.outFee)||b.outFee<0||b.outFee>10000)bad('Choose listed plans and a whole EGP fee from 0 to 10000.');
   await db.prepare("UPDATE records SET data=json_set(data,'$.outFee',?,'$.net',json(?)) WHERE kind='facility' AND id=?").bind(b.outFee,JSON.stringify([...new Set(b.net)]),f.id).run();
   await audit(db,a,'updated facility network and surcharge',f.id);return json({ok:true});
  }
  if((path==='/api/reservation-quote'||path==='/api/reserve')&&m==='POST'){
   require('patient');const b=await body();
   const confirm=path.endsWith('/reserve');
   let id;
   if(confirm){
    if(typeof b.key!=='string'||!/^[-a-f0-9]{36}$/.test(b.key))bad('Reopen the reservation review.');
    id=await tokenKey(a.id+'|'+b.key);
    const prior=await db.prepare('SELECT * FROM bookings WHERE id=? AND patient=?').bind(id,a.id).first();
    if(prior){const saved=JSON.parse(prior.data);if(saved.version!==b.version)bad('Use a fresh reservation review.',409);return json({id,patient:saved.patientDue??saved.receipt.due/100});}
   }
   const {slot,doctor,facility,q,policy}=await reservationQuote(db,a.id,b);
   if(!confirm)return json(q);
   if(q.version!==b.version)bad('The estimate changed. Review the current quote.',409);
   if(q.status==='Out of network'&&b.acceptExtra!==true)bad('Acknowledge the out-of-network total.');
   const at=new Date().toISOString(),data={doctor:doctor.id,doctorName:doctor.display,facility:facility.id,facilityName:facility.name,date:slot.date,time:slot.time,planId:b.plan,claim:'Not submitted',...q,receipt:{...q.receipt,at},events:[{at,action:'booked',role:a.role,actor:a.id}]};
   // Guard facility and policy inputs inside the slot acquisition statement.
   const guard=" AND EXISTS(SELECT 1 FROM records WHERE kind='facility' AND id=? AND json_extract(data,'$.active')=1 AND json_extract(data,'$.fee')=? AND coalesce(json_extract(data,'$.outFee'),120)=? AND json_extract(data,'$.net')=? AND coalesce(json_extract(data,'$.prior'),0)=?) AND EXISTS(SELECT 1 FROM records WHERE kind='doctor' AND id=? AND json_extract(data,'$.active')=1 AND json_extract(data,'$.facility')=?)";
   const args=[id,a.id,JSON.stringify(data),slot.id,facility.id,facility.fee,facility.outFee??120,JSON.stringify(facility.net),facility.prior?1:0,doctor.id,facility.id];
   const policyGuard=policy?" AND EXISTS(SELECT 1 FROM records WHERE kind='private-profile' AND id=? AND json_extract(data,'$.plan')=? AND json_extract(data,'$.period')=? AND json_extract(data,'$.status')='Active') AND EXISTS(SELECT 1 FROM records WHERE kind='insurer' AND id=? AND json_extract(data,'$.active')=1 AND json_extract(data,'$.plan')=?)":"";
   if(policy)args.push(a.id,b.plan,policy.period,b.plan,q.plan);
   const row=await db.prepare("INSERT OR IGNORE INTO bookings SELECT ?,?,slots.id,'Confirmed',? FROM slots WHERE slots.id=? AND "+unblocked+" AND "+unbooked+guard+policyGuard).bind(...args).run();
   if(!row.meta.changes){const replay=await db.prepare('SELECT data FROM bookings WHERE id=?').bind(id).first();if(replay&&JSON.parse(replay.data).version===q.version)return json({id,patient:q.patient});bad('Slot or coverage changed. Review again.',409);}
   return json({id,patient:q.patient},201);
  }
  if(path==='/api/bookings'&&m==='GET'){
   require('patient','doctor','facility','admin','insurer');
   const scope=({patient:'patient=?',doctor:"EXISTS(SELECT 1 FROM records WHERE kind='doctor' AND id=json_extract(bookings.data,'$.doctor') AND json_extract(data,'$.account')=?)",facility:"json_extract(data,'$.facility')=(SELECT json_extract(data,'$.facility') FROM records WHERE kind='manager' AND id=?)",admin:'1',insurer:insurerBookingScope})[a.role];
   const stmt=db.prepare('SELECT * FROM bookings WHERE '+scope+' ORDER BY rowid DESC');
   const args=a.role==='admin'?[]:a.role==='insurer'?await insuranceReviewArgs(req,a):[a.id];
   const rows=(await stmt.bind(...args).all()).results;
   return json({bookings:rows.map(r=>{const p=JSON.parse(r.data),base={...rowJSON(r),receipt:receipt(p,r.state),financial:financial(p,r.state),actions:isVolumeFixture(r.id)?[]:permittedActions(a,r,p)};
    delete base.patient;delete base.version;delete base.planId;
    if(a.role!=='admin'&&base.events)base.events=base.events.map(({at,role,action})=>({at,role,action}));
    if(['doctor','insurer'].includes(a.role)){delete base.entries;delete base.events;}
    return base;})});
  }
  if(path==='/api/booking-action'&&m==='POST'){
   require('patient','doctor','facility','insurer','admin');const b=await body();
   const reviewer=a.role==='insurer';
   if(reviewer&&req.headers.get('origin')!==u.origin)bad('A same-origin request is required.',403);
   const reviewerGuard=reviewer?' AND '+insurerBookingScope:'';
   const reviewArgs=reviewer?await insuranceReviewArgs(req,a):[];
   const r=await db.prepare('SELECT * FROM bookings WHERE id=?'+reviewerGuard).bind(b.id||'',...reviewArgs).first();
   if(!r||(isVolumeFixture(r.id)&&a.role!=='admin'))bad('Reservation unavailable.',404);
   if(isVolumeFixture(r.id))bad('Simulated fixture reservations are read-only.',409);
   const p=JSON.parse(r.data);if(!reviewer&&!await bookingScope(db,a,p,r.patient))bad('Reservation unavailable.',403);
   if(!permittedActions(a,r,p).includes(b.action))bad('Action unavailable at this stage.',409);
   p.receipt??=receipt(p,r.state);
   let state=r.state,slot=r.slot;const at=new Date().toISOString();
   if(b.action==='reschedule'){
    const s=await db.prepare('SELECT * FROM slots WHERE id=? AND doctor=? AND '+unblocked+' AND '+unbooked).bind(b.slot||'',p.doctor).first();
    if(!s||s.date+' '+s.time<=cairoNow())bad('Choose a future available slot for the same doctor.');
    if(p.status!=='Self-pay'){
     const policy=await entry(db,'private-profile',r.patient),[start,end]=(policy?.period||'').split(' / ');
     if(!p.planId||!(await entry(db,'insurer',p.planId))?.active||policy?.plan!==p.planId||policy.status!=='Active'||s.date<start||s.date>end)bad('Policy unavailable for this date. Cancel and rebook to review a new estimate.');
    }
    slot=s.id;p.date=s.date;p.time=s.time;
   }else if(b.action==='cancel'||b.action==='no-show'){state=b.action==='cancel'?'Cancelled':'No show';if(p.approval==='Pending')p.approval='Closed';}
   else if(b.action==='attend')state='Attended';
   else if(b.action==='approve'||b.action==='deny')p.approval=b.action==='approve'?'Approved':'Denied';
   else if(b.action==='claim'||b.action==='settle')p.claim=b.action==='claim'?'Submitted':'Paid (demo)';
   else {const f=financial(p,state);(p.entries??=[]).push({at,action:b.action,amount:f.balance});}
   (p.events??=[]).push({at,role:a.role,actor:a.id,action:b.action});
   const guard=b.action==='reschedule'?' AND EXISTS(SELECT 1 FROM slots WHERE id=? AND '+unblocked+' AND '+unbooked+')':'';
   const args=[state,slot,JSON.stringify(p),r.id,r.state,r.data];if(guard)args.push(slot);
   const result=await db.prepare('UPDATE OR IGNORE bookings SET state=?,slot=?,data=? WHERE id=? AND state=? AND data=?'+guard+reviewerGuard).bind(...args,...(reviewer?await insuranceReviewArgs(req,a):[])).run();
   if(!result.meta.changes)bad('Reservation changed. Refresh and retry.',409);
   return json({ok:true});
  }

  if(avatarRoute){
   if(!a)bad('Sign in to manage your profile photo.',401);
   if(u.search)bad('Unexpected query parameters.',400);
   if(m==='GET'){
    const saved=await entry(db,'private-avatar',a.id);
    if(!saved)bad('Photo unavailable.',404);
    return new Response(from64(saved.data),{headers:{'content-type':saved.mime,'cache-control':'private, no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin','x-robots-tag':'noindex, nofollow'}});
   }
   if(req.headers.get('origin')!==u.origin)bad('Cross-site request rejected.',403);
   if(isVolumeFixture(a.id))bad('Simulated fixture profiles are read-only.',409);
   if(req.headers.get('x-uc-avatar-action')==='remove'){
    await db.prepare("DELETE FROM records WHERE kind='private-avatar' AND id=?").bind(a.id).run();
    return json({ok:true});
   }
   const surface=a.role==='doctor'?'doctor-image':a.role==='patient'?'patient-image':'user-image';
   const content=await readImageBytes(req,IMAGE_FILE_LIMIT),mime=profileMediaUploadType(surface,req.headers.get('x-uc-avatar-name'),content);
   if(!mime)bad('Choose a PNG or JPEG image with a matching file extension.',415);
   if((await auth(db,req))?.id!==a.id)bad('Sign in again.',401);
   await storeImage(db,'private-avatar',a.id,mime,content);
   return json({ok:true},201);
  }

  if(path==='/api/profile-detail'){
   const admin=a?.role==='admin';
   require('patient','doctor','admin');
   const id=admin?u.searchParams.get('account'):a.id;
   const target=await db.prepare("SELECT id,display,role FROM accounts WHERE id=? AND role IN ('patient','doctor')").bind(id||'').first();
   if(!target)bad('Profile unavailable.',404);
   if(m==='GET')return json(await privateDetail(db,target,admin));
   if(m==='POST'){
    if(isVolumeFixture(id))bad('Simulated fixture profiles are read-only.',409);
    const patch=await body(),allowed=allowedProfileKeys(target.role,admin);
    if(!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.entries(patch).every(([k,v])=>allowed.includes(k)&&(v===''||profileChoices[k].includes(v))))bad('Choose the supplied sample options.');
    if(patch.plan&&!(await entry(db,'insurer',patch.plan))?.active)bad('Choose an active sample plan.');
    await db.prepare("INSERT INTO records VALUES ('private-profile',?,?) ON CONFLICT(kind,id) DO UPDATE SET data=json_patch(records.data,excluded.data)").bind(id,JSON.stringify(patch)).run();
    await audit(db,a,'updated sample profile',id);return json({ok:true});
   }
  }
  if(path==='/api/profile'&&m==='GET'){
   if(!a)bad('Sign in to view your profile.',401);const d=await db.prepare('SELECT id,name,template,created FROM documents WHERE account=? ORDER BY created DESC').bind(a.id).all();
   const doctors=a.role==='doctor'?(await list(db,'doctor')).filter(x=>x.account===a.id):[];
   return json({user:safeUser(a),documents:d.results,doctors,avatarEnabled,hasAvatar:avatarEnabled&&!!(await entry(db,'private-avatar',a.id)),documentPilot:profileFileEnabled(req,env),liveDocumentUploads:env.PRODUCTION===true&&profileFileEnabled(req,env),syntheticId:a.id==='demo-patient'?'UC-DEMO-0001':null});
  }
  if(path==='/api/consent'&&m==='POST'){require('patient');const b=await body();await db.prepare('UPDATE accounts SET lookup=? WHERE id=?').bind(b.allow===true?1:0,a.id).run();await audit(db,a,'lookup consent changed',a.id);return json({ok:true});}
  if(path==='/api/lookup'&&m==='POST'){
   require('insurer');const b=await body();
   if(b.id!=='UC-DEMO-0001')bad('Only the fictional identifier UC-DEMO-0001 is accepted. Never enter a real national ID.');
   const p=await db.prepare("SELECT p.id,p.display,r.data AS profile FROM accounts p JOIN records r ON r.kind='private-profile' AND r.id=p.id WHERE p.id='demo-patient' AND p.role='patient' AND p.active=1 AND p.lookup=1 AND "+insuranceReviewScope("json_extract(r.data,'$.plan')")).bind(...await insuranceReviewArgs(req,a)).first();
   if(!p)bad('No consented sample member is available for your assigned plan.',403);
   await audit(db,a,'sample ID lookup',p.id);
   const coverage=await assignedCoverage(db,p,JSON.parse(p.profile));
   return json({name:p.display,reference:'UC-DEMO-0001',plan:coverage?.plan||'Unassigned',company:coverage?.company,status:coverage?.status||'Unassigned',note:'Private reports and documents are excluded from lookup.'});
  }

  if(path==='/api/upload'&&m==='POST'){
   require('patient','doctor');const f=await req.formData().catch(()=>bad('Use the sample upload form.'));
   const k=f.get('kind'),file=f.get('file');
   if(!(a.role==='doctor'?['credential']:['report','lab']).includes(k)||!(file instanceof File)||file.size>200||await file.text()!==template[k])bad('Only an unchanged UniCare sample file is accepted; no real documents.');
   const id=uid();await db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?)').bind(id,a.id,k,'UniCare sample '+k,template[k],new Date().toISOString()).run();
   await audit(db,a,'uploaded demo template',id);return json({ok:true,id},201);
  }
  if(path==='/api/document'&&m==='GET'){require('patient','doctor');const g=await db.prepare('SELECT name,content FROM documents WHERE id=? AND account=?').bind(u.searchParams.get('id'),a.id).first();if(!g)bad('Document not found.',404);return json(g);}
  if(path==='/api/slot'&&m==='POST'){
   require('doctor');const b=await body(),d=await entry(db,'doctor',b.doctor);
   if(!d?.active||d.account!==a.id)bad('No access to that doctor calendar.',403);
   const date=clean(b.date,10),time=clean(b.time,5);
   if(!validDay(date)||!validTime(time)||date+' '+time<=cairoNow())bad('Choose a valid future date and time.');
   await db.prepare('INSERT OR IGNORE INTO slots VALUES (?,?,?,?)').bind(d.id+'_'+date+'_'+time,d.id,date,time).run();return json({ok:true});
  }
  if(path==='/api/health'&&m==='GET'){
   require('patient','doctor');
   if(a.role==='doctor'){
    if(a.id!=='demo-doctor')return json({shared:[]});
    const share=await entry(db,'share','demo-patient-to-demo-doctor');
    if(!share?.allowed)return json({shared:[]});
    const rr=await db.prepare("SELECT id,name,template,created FROM documents WHERE account='demo-patient' ORDER BY created DESC").all();
    return json({shared:rr.results});
   }
   const docs=await db.prepare("SELECT id,name,template,content,created FROM documents WHERE account=? ORDER BY created DESC").bind(a.id).all();
   const share=a.id==='demo-patient'?await entry(db,'share','demo-patient-to-demo-doctor'):null;
   return json({docs:docs.results.map(({content,...d})=>d),sharing:!!share?.allowed,canShare:a.id==='demo-patient'});
  }
  if(path==='/api/health'&&m==='POST'){
   require('patient','doctor');const b=await body();
   if(b.action==='share'){
    if(a.id!=='demo-patient')bad('Use the seeded patient account to try record sharing.',403);
    await save(db,'share','demo-patient-to-demo-doctor',{allowed:b.allow===true});
    await audit(db,a,b.allow?'granted record access':'revoked record access','demo-doctor');
    return json({ok:true});
   }
   if(b.action==='emergency'){
    if(a.role!=='patient')bad('Switch to a patient test account.',403);
    await audit(db,a,'opened fictional emergency summary',a.id);
    return json({name:a.display,summary:'No real allergies, treatments or emergency contacts are present. This fictional emergency access was audited.'});
   }
   const doc=await db.prepare('SELECT id,name,template,content FROM documents WHERE id=?').bind(b.id).first();
   const owned=doc?await db.prepare('SELECT account FROM documents WHERE id=?').bind(doc.id).first():null;
   const shared=a.id==='demo-doctor'&&owned?.account==='demo-patient'&&(await entry(db,'share','demo-patient-to-demo-doctor'))?.allowed;
   if(!doc||(!shared&&owned?.account!==a.id))bad('Sample document not available to this account.',404);
   if(b.action==='view'){await audit(db,a,'read sample shared document',doc.id);return json({name:doc.name,content:doc.content});}
   if(b.action==='extract'){
    if(shared)bad('Document processing is reserved for its owner in this demo.',403);
    const extraction={name:doc.name,template:doc.template,source:doc.id,content:doc.content,method:'Deterministic parsing of the approved text template (not live OCR).'};
    await save(db,'extraction',doc.id,extraction);await audit(db,a,'processed sample template',doc.id);return json(extraction);
   }
   if(b.action==='answer'){
    const lab=doc.template==='lab';
    return json({answer:lab?'This fictional report contains two sample values: 13.1 and 13.6 g/dL. It does not provide a clinical interpretation.':doc.template==='report'?'This is a sample visit note. No diagnosis or assessment is included.':'This is a fictional credential template, not evidence of a real medical license.',name:doc.name,id:doc.id,page:1,values:lab?[13.1,13.6]:null});
   }
   bad('Select a supported sample record action.');
  }
  if(path==='/api/contact'&&m==='POST'){
   const b=await body();if(!['Directory feedback','Demo access','Partnership enquiry'].includes(b.topic))bad('Choose a sample topic.');
   const id=uid();await save(db,'contact',id,{topic:b.topic,created:new Date().toISOString(),status:'New sample request'});return json({reference:id.slice(0,8),ok:true},201);
  }
  if(path==='/api/cms/dashboard'&&m==='GET'){
   require('admin');
   let fixture;
   if(typeof env.CRM_VOLUME==='function')try{fixture=await env.CRM_VOLUME();}catch{fixture={state:'blocked'};}
   return json({...await crmDashboard(db),...(fixture?{fixture}:{})});
  }
  if(path==='/api/cms'&&m==='GET'){
   require('admin');const kind=u.searchParams.get('kind');
   if(kind==='reference-facility')return json({rows:await referenceDirectory(db)});
   if(kind==='account'){const rr=await db.prepare('SELECT id,username,display,role,active FROM accounts ORDER BY id').all();const assignmentRows=await db.prepare("SELECT id,json_extract(data,'$.plan') AS plan,json_extract(data,'$.status') AS status FROM records WHERE kind='private-profile'").all();const profiles=new Map(assignmentRows.results.map(p=>[p.id,p]));const plans=await list(db,'insurer'),reviewers=new Map((await list(db,'insurance-reviewer')).map(r=>[r.id,r.plan]));return json({rows:rr.results.map(r=>{const p=profiles.get(r.id),reviewPlan=r.role==='insurer'?reviewers.get(r.id):undefined,ins=plans.find(i=>i.id===(r.role==='insurer'?reviewPlan:p?.plan));return {...r,qaFixture:isVolumeFixture(r.id),company:ins?.name,plan:ins?.plan,assignmentStatus:p?.status,reviewPlan};})});}
   if(kind==='claim'){
    const rr=await db.prepare("SELECT state,data FROM bookings ORDER BY rowid DESC LIMIT 100").all();
    return json({rows:rr.results.map(r=>{const {facilityName,date,approval,claim,plan}=JSON.parse(r.data);return {facilityName,date,approval,claim,plan,reservation:r.state}})});
   }
   if(kind==='audit'){const rr=await db.prepare('SELECT actor,event,subject,created FROM audit ORDER BY created DESC LIMIT 40').all();return json({rows:rr.results});}
   if(![...masters,'contact'].includes(kind))bad('Invalid CMS category.');
   const rows=await list(db,kind);
   if(coverEnabled&&['article','facility'].includes(kind)){const covers=await coverSet(db);return json({rows:rows.map(x=>({...x,coverEnabled:kind==='article'||['Hospital','Clinic'].includes(x.type),hasCover:covers.has(kind+':'+x.id)}))});}
   return json({rows});
  }
  if(path==='/api/cms/insurance-reviewer'&&m==='POST'){
   require('admin');
   if(req.headers.get('origin')!==u.origin)bad('A same-origin request is required.',403);
   const {account,plan}=await body();
   if(typeof account!=='string'||!key(account)||isVolumeFixture(account)||!(plan===null||['0','1','2'].includes(plan)))bad('Select a demo reviewer and an available plan, or remove access.');
   const reviewer=await db.prepare("SELECT id FROM accounts WHERE id=? AND role='insurer'").bind(account).first();
   if(!reviewer)bad('Insurance reviewer account not found.',404);
   const changed=plan===null
    ?db.prepare("DELETE FROM records WHERE kind='insurance-reviewer' AND id=?").bind(account)
    :db.prepare(`INSERT INTO records(kind,id,data)
      SELECT 'insurance-reviewer',?,json_object('plan',?) WHERE EXISTS(SELECT 1 FROM accounts WHERE id=? AND role='insurer' AND active=1)
      AND EXISTS(SELECT 1 FROM records WHERE kind='insurer' AND id=? AND json_extract(data,'$.active')=1)
      ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data WHERE records.data<>excluded.data`).bind(account,plan,account,plan);
   const changedAudit=db.prepare('INSERT INTO audit SELECT ?,?,?,?,? WHERE changes()=1').bind(uid(),a.id,plan===null?'removed demo insurance reviewer access':'assigned demo insurance reviewer to plan '+plan,account,new Date().toISOString());
   const [saved]=await db.batch([changed,changedAudit]);
   if(plan!==null&&!saved.meta.changes){
    const current=await db.prepare(`SELECT 1 FROM records r JOIN accounts a ON a.id=r.id AND a.active=1 AND a.role='insurer'
     JOIN records p ON p.kind='insurer' AND p.id=json_extract(r.data,'$.plan') AND json_extract(p.data,'$.active')=1
     WHERE r.kind='insurance-reviewer' AND r.id=? AND p.id=?`).bind(account,plan).first();
    if(!current)bad('Select an active reviewer and active demo plan.',409);
   }
   return json({ok:true});
  }
  if(path==='/api/cms/bulk'&&m==='POST'){
   require('admin');
   if(req.headers.get('origin')!==u.origin)bad('A same-origin request is required.',403);
   return await archiveCmsSelection(db,a,await tokenKey(cookie(req)),await body());
  }
  if(path==='/api/cms'&&m==='POST'){
   require('admin');const b=await body(),kind=b.kind,id=clean(b.id,64);if(!key(id))bad('Use an alphanumeric or hyphenated ID.');
   if(isVolumeFixture(id))bad('Simulated fixture rows are read-only and cannot be enabled.',409);
   if(kind==='account'){if(id===a.id)bad('You cannot change your own admin account here.');const n=await db.prepare("UPDATE accounts SET active=? WHERE id=? AND role<>'admin'").bind(b.active?1:0,id).run();if(!n.meta.changes)bad('No editable account with that ID.',404);await audit(db,a,'changed demo account status',id);return json({ok:true,id});}
   if(!masters.includes(kind))bad('Invalid CMS category.');
   const prev=await entry(db,kind,id),src=b.fields??{};let data;
   if(kind==='facility'){
    if(!['Hospital','Clinic','Laboratory'].includes(src.type))bad('Choose a facility type.');
    data={...prev,name:clean(src.name,85),ar:clean(src.name,85),type:src.type,region:clean(src.region,40),specialty:clean(src.specialty,45),fee:Math.max(0,Math.min(10000,Number(src.fee)||0)),description:clean(src.description,300),district:clean(src.district,80),hours:clean(src.hours,75),net:String(src.net??'').split(',').filter(x=>/^[012]$/.test(x.trim())).map(Number),prior:src.prior===true,services:prev?.services??[],gallery:prev?.gallery??[]};
   }else if(kind==='doctor'){
    const fac=await entry(db,'facility',src.facility);if(!fac||isVolumeFixture(fac.id))bad('Facility ID does not exist.');
    if(src.account&&!await db.prepare("SELECT id FROM accounts WHERE id=? AND role='doctor' AND active=1").bind(src.account).first())bad('Doctor account does not exist.');
    data={display:clean(src.display,75),facility:fac.id,specialty:clean(src.specialty,60),bio:clean(src.bio,350),account:clean(src.account,48)};
   }else if(kind==='insurer'){if(!['0','1','2'].includes(id))bad('Use one of the three sample plan IDs, 0, 1, or 2.');data={name:clean(src.name,85),plan:clean(src.plan,45)};}
   else if(kind==='article'){const link=clean(src.source,350);if(link&&!/^https:\/\/[^\s]+$/i.test(link))bad('Use an HTTPS source link.');data={title:clean(src.title,130),category:clean(src.category,60),summary:clean(src.summary,300),body:clean(src.body,3500),source:link,image:prev?.image,imageAlt:prev?.imageAlt};}
   else if(kind==='crm-news'){
    if(req.headers.get('origin')!==u.origin)bad('A same-origin request is required.',403);
    const photo=clean(src.photo,8),section=clean(src.section,24),cta=clean(src.cta,45);
    const allowed=['A02','A04','A47'];
    if(!allowed.includes(photo)||((section||cta)&&(!['facility','claim','article'].includes(section)||!cta)))bad('Choose an available slide photo and provide both button fields, or leave them blank.');
    const title=clean(src.title,95),tag=clean(src.tag,40),copy=clean(src.copy,350);
    if(!title||!tag||!copy)bad('Enter a headline, category and news text.');
    const alts={A02:'Hands hold printed pages for review',A04:'Hands write an appointment on a paper calendar',A47:'Hands write in an open notebook'};
    data={title,tag,copy,section,cta,image:'/blog-photos/'+photo+'.webp',alt:alts[photo],source:blogPhotos[photo][1]};
   }
   else if(kind==='social'){const name=clean(src.network,30),url=src.url?socialUrl(name,clean(src.url,350)):null;if(!Object.hasOwn(SOCIAL_HOSTS,name)||(!url&&b.active))bad('Enter the HTTPS URL of the official profile on the selected platform.');data={name,network:name,url:url??''};}
   else data={title:clean(src.title,120),body:clean(src.body,2500)};
   if(!['name','display','title'].some(k=>data[k]))bad('A name or title is required.');
   if(kind==='doctor'&&b.active===true){
    // Prevent a concurrent facility archive from creating an active orphan doctor.
    const result=await db.prepare(`INSERT INTO records(kind,id,data) SELECT 'doctor',?,? WHERE EXISTS(
      SELECT 1 FROM records WHERE kind='facility' AND id=? AND json_extract(data,'$.active')=1
     ) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data`).bind(id,JSON.stringify({...data,active:true}),data.facility).run();
    if(!result.meta.changes)bad('Choose an active facility for an active doctor.',409);
   }else await save(db,kind,id,{...data,active:b.active===true});
   await audit(db,a,'saved '+kind,id);return json({ok:true,id});
  }
  return json({error:'Not found.'},404);
 }catch(e){if(!e.code)console.error('UniCare request failed',e?.stack??e?.message);return json({error:e.code?e.message:'The demo database request failed.'},e.code??500);}
}};
