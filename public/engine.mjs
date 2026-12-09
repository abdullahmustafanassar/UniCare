export const regions=['Alexandria','Aswan','Asyut','Beheira','Beni Suef','Cairo','Dakahlia','Damietta','Faiyum','Gharbia','Giza','Ismailia','Kafr El Sheikh','Luxor','Matrouh','Minya','Monufia','New Valley','North Sinai','Port Said','Qalyubia','Qena','Red Sea','Sharqia','Sohag','South Sinai','Suez'];
export const arRegions=['الإسكندرية','أسوان','أسيوط','البحيرة','بني سويف','القاهرة','الدقهلية','دمياط','الفيوم','الغربية','الجيزة','الإسماعيلية','كفر الشيخ','الأقصر','مطروح','المنيا','المنوفية','الوادي الجديد','شمال سيناء','بورسعيد','القليوبية','قنا','البحر الأحمر','الشرقية','سوهاج','جنوب سيناء','السويس'];
export const specs=['Cardiology','Family Medicine','Dermatology','Orthopedics','Pediatrics','Diagnostics'];
export const arSpecs=['القلب','طب الأسرة','الجلدية','العظام','الأطفال','التشخيص'];
export const plans=['Sample Blue','Sample Gold','Sample Family'];
const icons=['heart','clinic','cross','cross','clinic','flask'];
const raw=[
['UC01','Riverlight Clinic','عيادة ضوء النهر','Cairo','Clinic','Cardiology',[0,1],1,440],
['UC02','Meridian Hospital','مستشفى ميريديان','Cairo','Hospital','Family Medicine',[0,2],0,330],
['UC03','Juniper Care Centre','مركز جونيبر للرعاية','Giza','Clinic','Dermatology',[1,2],0,360],
['UC04','Harbourview Hospital','مستشفى هاربورفيو','Alexandria','Hospital','Orthopedics',[1],1,560],
['UC05','Acacia Pediatric Clinic','عيادة أكاسيا للأطفال','Luxor','Clinic','Pediatrics',[2],0,315],
['UC06','Sunwell Diagnostics','مركز صن ويل للتشخيص','Aswan','Laboratory','Diagnostics',[0],0,290],
['UC07','Lotus Point Hospital','مستشفى لوتس بوينت','Dakahlia','Hospital','Cardiology',[0,2],1,480],
['UC08','Northbay Clinic','عيادة نورث باي','Port Said','Clinic','Family Medicine',[0,1,2],0,320],
['UC09','Coralway Clinic','عيادة كورال واي','Red Sea','Clinic','Orthopedics',[2],0,410],
['UC10','Greenstone Hospital','مستشفى جرين ستون','Asyut','Hospital','Pediatrics',[],0,370]];
export const providers=raw.map(([id,name,ar,region,type,specialty,net,prior,fee])=>({id,name,ar,region,type,specialty,net,prior:!!prior,fee,icon:icons[specs.indexOf(specialty)]}));
export const times=['09:00','10:30','12:00','14:30'];
export const dates=['Demo day 1','Demo day 2','Demo day 3'];
export const documents={
  visit:{name:'Cardiology visit summary',type:'Visit note',when:'2026-11-19',page:1,text:'Fictional consultation summary. A follow-up visit was recorded for this example. No diagnosis or medical advice is included.'},
  lab:{name:'Sample laboratory report',type:'Lab report',when:'2026-10-06',page:2,text:'Illustrative haemoglobin values: 13.1 g/dL on 6 October and 13.6 g/dL on 19 November. These fictional values are for chart demonstration only.'},
  med:{name:'Sample medication-list document',type:'Uploaded document',when:'2026-09-21',page:1,text:'Synthetic medication-list document. Drug names and dosing were intentionally omitted.'}
};
export const init=()=>({bookings:[],records:['visit','lab'],shares:[],events:[]});
export function eligibility(provider,plan,service=provider.specialty){
 if(plan==='self')return 'Self-pay';
 if(plan===''||plan==null||!/^\d$/.test(String(plan))||!plans[Number(plan)])return 'Unable to verify';
 if(service!==provider.specialty||!provider.net.includes(Number(plan)))return 'Out of network';
 return provider.prior?'Preauthorization required':'Eligible (demo)';
}
export function selectProviders({q='',region='',specialty='',type='',plan=''}={}){
 const term=q.toLowerCase().trim();return providers.filter(p=>(!term||[p.id,p.name,p.ar,p.region,p.specialty,arRegions[regions.indexOf(p.region)],arSpecs[specs.indexOf(p.specialty)]].some(v=>v?.toLowerCase().includes(term)))&&(!region||p.region===region)&&(!specialty||p.specialty===specialty)&&(!type||p.type===type)&&(!plan||p.net.includes(Number(plan))));
}
export function reserve(state,provider,plan,day,time){
 const e=eligibility(provider,plan);
 if(!['Self-pay','Eligible (demo)','Preauthorization required'].includes(e)||!dates.includes(day)||!times.includes(time))return {error:'Choose a valid coverage option and slot.'};
 if(state.bookings.some(b=>b.provider===provider.id&&b.day===day&&b.time===time&&b.booking!=='Cancelled'))return {error:'That sample slot is already held.'};
 const b={id:'UC-'+String(state.bookings.length+1).padStart(4,'0'),provider:provider.id,plan,day,time,booking:'Confirmed (demo)',authorization:e==='Preauthorization required'?'Pending':e==='Self-pay'?'Not applicable':'Not required',claim:'Not submitted'};
 state.bookings.unshift(b);state.events.unshift('Appointment '+b.id+' confirmed in demo.');return {booking:b};
}
export function advance(state,id,action,role){
 const b=state.bookings.find(b=>b.id===id);if(!b)return false;
 if(role==='Patient'&&action==='cancel'&&b.booking==='Confirmed (demo)'){b.booking='Cancelled';if(b.authorization==='Pending')b.authorization='Closed';}
 else if(role==='Insurer / TPA'&&b.authorization==='Pending'&&['approve','deny'].includes(action)){b.authorization=action==='approve'?'Approved (demo)':'Denied (demo)';}
 else if(role==='Provider'&&action==='attend'&&b.booking==='Confirmed (demo)'&&['Approved (demo)','Not applicable','Not required'].includes(b.authorization)){b.booking='Attended (demo)';}
 else if(role==='Provider'&&action==='submit'&&b.booking==='Attended (demo)'&&b.claim==='Not submitted'&&b.plan!=='self'){b.claim='Submitted (demo)';}
 else if(role==='Insurer / TPA'&&action==='review'&&b.claim==='Submitted (demo)'){b.claim='Under review (demo)';}
 else if(role==='Insurer / TPA'&&action==='settle'&&b.claim==='Under review (demo)'){b.claim='Paid (demo)';}
 else return false;
 state.events.unshift(b.id+': '+action+' recorded in demo.');return true;
}

