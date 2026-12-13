import {createHash,randomBytes} from 'node:crypto';
import {createVolumeFixture} from './fixtures/volume-fixture.mjs';
export {crmVolumeStatements} from './crm-volume-statements.mjs';
const prefix='qa-live-';
const flags={active:false,qaFixture:true};
const id=(kind,old)=>prefix+kind+'-'+old.slice(-3);
const accountId=old=>id(old.startsWith('demo-qa-patient-')?'p':'d',old);
const doctorId=old=>id('clinician',old);
const facilityId=old=>id(old.startsWith('QA-H-')?'hospital':'clinic',old);
const slotId=old=>old.replace(/^QA-DR-(\d{3})_/,(_,part)=>prefix+'clinician-'+part+'_');
const json=JSON.stringify;
export async function createCrmVolumePayload(){
 const {db,today}=await createVolumeFixture();
 try{
  const rows=(sql)=>db.prepare(sql).all();
  const plans=rows("SELECT id,data FROM records WHERE kind='insurer'").map(({id,data})=>[id,JSON.parse(data).plan]);
  const accounts=rows("SELECT id,role FROM accounts WHERE role IN ('patient','doctor') ORDER BY id").map(a=>[
   accountId(a.id),accountId(a.id),a.role,'Sample '+a.role+' '+a.id.slice(-3),
   randomBytes(16).toString('hex'),randomBytes(32).toString('hex'),0,0
  ]);
  const records=rows("SELECT kind,id,data FROM records WHERE kind IN ('facility','doctor','private-profile') ORDER BY kind,id").map(r=>{
   const data=JSON.parse(r.data);
   if(r.kind==='facility')return [r.kind,facilityId(r.id),json({...data,...flags})];
   if(r.kind==='doctor')return [r.kind,doctorId(r.id),json({...data,...flags,facility:facilityId(data.facility),account:accountId(data.account)})];
   return [r.kind,accountId(r.id),json({...data,qaFixture:true})];
  });
  const documents=rows('SELECT * FROM documents ORDER BY id').map(d=>[
   prefix+d.template+'-'+accountId(d.account).slice(prefix.length),accountId(d.account),d.template,d.name,d.content,d.created
  ]);
  const slots=rows('SELECT * FROM slots ORDER BY id').map(s=>[slotId(s.id),doctorId(s.doctor),s.date,s.time]);
  const bookings=rows('SELECT * FROM bookings ORDER BY slot').map(b=>{
   const p=JSON.parse(b.data),bookingId=prefix+'booking-'+createHash('sha256').update(b.slot).digest('hex').slice(0,32);
   return [bookingId,accountId(b.patient),slotId(b.slot),b.state,json({...p,doctor:doctorId(p.doctor),facility:facilityId(p.facility),qaFixture:true,events:p.events.map(e=>({...e,actor:accountId(e.actor)}))})];
  });
  return {today,plans,volumes:{accounts,records,documents,slots,bookings}};
 }finally{db.close();}
}
