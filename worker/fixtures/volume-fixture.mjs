// Deliberately not imported by the application. Only localhost test code can use this fixture.
// It always opens a fresh in-memory SQLite database and never reads process.env.
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {createHash, randomUUID} from 'node:crypto';
import worker from '../index.mjs';
import {specs} from '../../public/engine.mjs';

const origin='https://unicare-fixture.invalid';
const n=(i)=>String(i+1).padStart(3,'0');
const dist=['Maadi','Heliopolis','Nasr City','New Cairo','Shubra','Abbassia','Mokattam','Zamalek','Downtown Cairo','Garden City'];
const avatars=['Harbor','Sage','Coral','Indigo'];
const icon=['heart','clinic','cross','cross','clinic','flask'];
const times=['08:00','08:30','09:00','09:30','10:00','10:30','11:00','11:30','12:00','12:30','13:00','13:30','14:00','14:30','15:00'];
const sample=(role,i)=>'demo-qa-'+role+'-'+n(i);
const fixtureDoctor=(i)=>'QA-DR-'+n(i);
const checksum=(s)=>createHash('sha256').update(s).digest('hex');
const memberFor=(id)=>'SAMPLE-'+checksum('demo-membership:'+id).slice(0,8).toUpperCase();
const iso=(d)=>d.toISOString().slice(0,10);
const cairoDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const shift=(day,n)=>iso(new Date(Date.parse(day+'T12:00:00Z')+86400000*n));

// One per process: the worker's own initialization promise is intentionally shared by requests.
let used=false;
export async function createVolumeFixture(){
 if(used)throw Error('Run each independent fixture in a fresh Node process.');
 used=true;
 const db=new DatabaseSync(':memory:');
 try {
 db.exec(await readFile(new URL('../../drizzle/0000_unicare.sql',import.meta.url),'utf8'));
 const prepare=(sql,args=[])=>({bind:(...values)=>prepare(sql,values),
  all:async()=>({results:db.prepare(sql).all(...args)}),
  first:async()=>db.prepare(sql).get(...args),
  run:async()=>({meta:db.prepare(sql).run(...args)})});
 const env={DB:{prepare,batch:async statements=>{
  db.exec('BEGIN');
  try{const results=[];for(const stmt of statements)results.push(await stmt.run());db.exec('COMMIT');return results;}
  catch(e){db.exec('ROLLBACK');throw e;}
 }},UNICARE_ADMIN_PASSWORD:randomUUID(),UNICARE_TEST_PASSWORD:randomUUID()};
 const request=(path,{cookie,body}={})=>worker.fetch(new Request(origin+path,{
  method:body?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(body?{origin,'content-type':'application/json'}:{})},
  body:body?JSON.stringify(body):undefined
 }),env);
 const get=async(path,cookie)=>check(await request(path,{cookie}),200,path);
 const post=async(path,cookie,body,status=200)=>check(await request(path,{cookie,body}),status,path);
 const admin=await post('/api/login',null,{username:'demo-admin',password:env.UNICARE_ADMIN_PASSWORD});
 const adminCookie=admin.cookie;
 // Keep stock articles, demo insurance plans, news and the administrator; replace only the baseline
 // directory/accounts in this fixture-owned in-memory database, never in the repository or on Vercel.
 db.exec("DELETE FROM records WHERE kind IN ('facility','doctor','private-profile'); DELETE FROM slots; DELETE FROM documents; DELETE FROM accounts WHERE role IN ('doctor','patient');");
 const put=db.prepare('INSERT INTO records VALUES (?,?,?)');
 const record=(kind,id,data)=>put.run(kind,id,JSON.stringify(data));
 const addDoc=db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?)');
 const addSlot=db.prepare('INSERT INTO slots VALUES (?,?,?,?)');
 const today=cairoDay(),period=shift(today,-14)+' / '+shift(today,120);
 const at=new Date().toISOString();
 const providers=Array.from({length:70},(_,i)=>{
  const type=i<20?'Hospital':'Clinic', suffix=n(i<20?i:i-20);
  const id='QA-'+(i<20?'H':'C')+'-'+suffix, specialty=specs[i%specs.length], district=dist[i%dist.length];
  record('facility',id,{
   name:'Fictional Cairo '+type+' '+suffix,
   ar:(i<20?'مستشفى':'عيادة')+' تجريبي بالقاهرة '+suffix,
   region:'Cairo',type,specialty,icon:icon[i%icon.length],district:district+', Cairo (test listing, no street address)',
   description:'Synthetic UniCare QA listing in '+district+'. This is not an operating provider.',
   hours:'Example only · Sun–Thu, 08:00–16:00',
   services:[specialty+' consultation (simulated)','Follow-up (simulated)'],
   gallery:['reception','exam'].map(scene=>({src:'/gallery-'+scene+'.jpg',alt:'Illustrative sample '+scene+' unrelated to any real provider'})),
   net:[[0,1,2],[0,2],[0,1],[1],[2],[]][i%6],prior:i%5===0,fee:300+(i%11)*25,outFee:80+(i%6)*15,active:true
  });
  return {id,specialty};
 });
 const patientCookies=[],doctorCookies=[];
 for(let i=0;i<100;i++){
  for(const role of ['patient','doctor']){
   const id=sample(role,i),{cookie}=await post('/api/register',null,{username:id,role,password:randomUUID()},200);
   const patient=role==='patient';
   (patient?patientCookies:doctorCookies).push(cookie);
   const contact='Fictional QA '+role+' '+n(i)+' · '+id+'@example.invalid';
   const shared={avatar:avatars[(i+(patient?0:1))%4],district:dist[i%dist.length]+' (sample)',contact};
   const profile=patient?{...shared,emergency:'Demo Emergency Contact '+n(i)+' · emergency-'+n(i)+'@example.invalid',
    ageBand:i%4===0?'Older adult (sample)':'Adult (sample)',allergies:i%9===0?'Sample allergy flag':'No allergies listed in example',
    medicines:i%11===0?'Example medication review pending':'No medicines listed in example',history:i%6===0?'Sample follow-up visit':'No history listed in example',
    plan:String(i%3),status:'Active',period}:
    {...shared,qualification:i%2?'Demo medical degree':'Demo specialty training',credentialStatus:'Sample credential on file',consultation:i%3?'On-site (sample)':'Virtual (sample)'};
   record('private-profile',id,profile);
   if(!patient){
    const f=providers[i%70];
    record('doctor',fixtureDoctor(i),{account:id,display:'Fictional Clinician '+n(i),facility:f.id,specialty:f.specialty,
     bio:'Synthetic professional biography for booking QA. No real professional or qualification is represented.',active:true});
   }
   for(const type of patient?['report','lab']:['credential']){
    addDoc.run('qa-'+id+'-'+type,id,type,'Synthetic '+type+' '+n(i),'UNICARE QA ONLY\nFictional '+type+'; contains no medical, identity or professional records.\n',at);
   }
  }
 }
 // Every patient visits ten different clinicians, every clinician gets ten reservations, and every
 // patient/doctor is assigned an open slot without sharing a date/time with their own reservations.
 const rounds=[1,2,4,6,7,9,12,16,24,38];
 for(let round=0;round<rounds.length;round++){
  for(let i=0;i<100;i++){
   const d=(i+round*13)%100,p=sample('patient',i),doctor=fixtureDoctor(d);
   const date=shift(today,rounds[round]+(i>=round*7+31?1:0)),time=times[(i+round*3)%times.length];
   const slot=doctor+'_'+date+'_'+time;
   addSlot.run(slot,doctor,date,time);
   // Both self-pay and three policy variants; out-of-network quotes require explicit consent.
   const payload={slot,plan:(i+round)%7===0?'self':String(i%3)};
   if(payload.plan!=='self')payload.member=memberFor(p);
   const {data:quote}=await post('/api/reservation-quote',patientCookies[i],payload);
   const {data:booked}=await post('/api/reserve',patientCookies[i],{...payload,key:randomUUID(),version:quote.version,acceptExtra:quote.status==='Out of network'},201);
   if(booked.patient!==quote.receipt.due/100)throw Error('Booked amount did not match reviewed quote.');
  }
 }
 // Leave one genuinely unreserved future opening on each calendar to test new bookings after seeding.
 for(let i=0;i<100;i++){
  const date=shift(today,48),time=times[i%times.length],doctor=fixtureDoctor(i);
  addSlot.run(doctor+'_'+date+'_'+time,doctor,date,time);
 }
 return {db,today,adminCookie,patientCookies,doctorCookies,get,post,request};
 } catch(e) {db.close();throw e;}
}
async function check(response,status,path){
 const data=await response.json();
 if(response.status!==status)throw Error(path+' returned '+response.status+': '+(data?.error??'unexpected response'));
 return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
