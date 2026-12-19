import {mountDropzonePicker,disposeDropzonePickers} from './dropzone-picker.mjs';
import {profileFilesMarkup,mountProfileFiles} from './profile-files.mjs';
import {isArabicPath, stripLocalePath, ucareLocaleHref, translateUI, ucLocalizeDom, ucArabicMetadata} from './locale.mjs';
import {enquiryMarkup,setupEnquiry} from './contact.mjs';
import {regions,specs} from './engine.mjs';
import {crmTable,mountCrmTables,resetCrmTables} from './crm-table.mjs';
import {dashboardMarkup,mountDashboard} from './crm-dashboard.mjs';
const $=s=>document.getElementById(s), main=$('content'), modal=$('dialog');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nav=[['home','Home'],['about','About Us'],['hospitals','Hospitals'],['clinics','Clinics'],['insurance','Medical Insurance'],['blog','Medical Blog'],['contact','Contact Us']];
const Arabic=isArabicPath(location.pathname),uiLocale=Arabic?'ar':'en';
const pagePath=h=>ucareLocaleHref(h==='home'?'/':'/'+h,uiLocale);
const present=(value)=>translateUI(value,uiLocale);
const localize=(element)=>Arabic&&ucLocalizeDom(element);
const arabicInfo=(text)=>Arabic?'<p class="hint uc-language-note">'+esc(text)+'</p>':'';
if(Arabic){
 const observer=new MutationObserver(records=>{
  for(const m of records){
   if(m.type==='attributes')localize(m.target);
   for(const n of m.addedNodes??[])localize(n);
  }
 });
 for(const r of [main,modal,$('account')])observer.observe(r,{childList:true,subtree:true});
 if(document.querySelector('.header-tools'))observer.observe(document.querySelector('.header-tools'),{attributes:true,attributeFilter:['aria-label','title'],subtree:true});
}
const link=(name,h,cl='btn')=>'<a class="'+cl+'" href="'+esc(pagePath(h))+'">'+esc(name)+'</a>';
const button=(name,action,extra='',cl='secondary')=>'<button type="button" class="'+cl+'" data-action="'+action+'" '+extra+'>'+esc(name)+'</button>';
const opt=(v,l=v,cur='')=>'<option value="'+esc(v)+'"'+(String(v)===String(cur)?' selected':'')+'>'+esc(l)+'</option>';
const field=(label,c)=>'<label class="field"><span>'+esc(label)+'</span>'+c+'</label>';
const inp=(n,v='',extra='')=>'<input name="'+n+'" value="'+esc(v)+'" '+extra+'>';
const sel=(n,o)=>'<select name="'+n+'">'+o+'</select>';
const listOpt=(xs,cur)=>xs.map(x=>opt(x,x,cur)).join('');
const subgroup=(text)=>'<p class="eyebrow">'+esc(text)+'</p>';
const mast=(label,title,copy='')=>'<div class="mast"><div class="shell">'+subgroup(label)+'<h1>'+esc(title)+'</h1><p>'+esc(copy)+'</p></div></div>';
const section=(content)=>'<section class="shell section">'+content+'</section>';
const msg=(s)=>'<p class="notice-box">'+esc(s)+'</p>';
const badge=(s)=>'<span class="badge">'+esc(s)+'</span>';
const panel=(title,body)=>'<article class="panel"><h3>'+esc(title)+'</h3>'+body+'</article>';
const img=(src,alt,extra='')=>'<img src="'+esc(src)+'" alt="'+esc(alt)+'" '+extra+'>';
const money=v=>new Intl.NumberFormat(Arabic?'ar-EG':'en-EG',{style:'currency',currency:'EGP',minimumFractionDigits:0,maximumFractionDigits:2}).format(Number(v)||0);
const dateText=d=>new Intl.DateTimeFormat(Arabic?'ar-EG':'en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
let db={facilities:[],doctors:[],insurers:[],pages:[],articles:[]},user=null,search={q:new URLSearchParams(location.search).get('q')?.slice(0,60)??''},blogSearch={},cmsKind='dashboard',cmsEditor=null,cmsEditorKind=null,archivePending=null,token=0,booking=null;
const route=()=>{const hash=location.hash.slice(1);const raw=((stripLocalePath(location.pathname)==='/'&&hash&&hash!=='content')?hash:stripLocalePath(location.pathname).replace(/^\//,'')).split('/');return [raw[0]==='index.html'?'home':raw[0]||'home',raw[1]||'']};
async function api(path,body){const response=await fetch('/api/'+path,body===undefined?{cache:'no-store',...(path==='cms/dashboard'?{headers:{'x-unicare-admin-read':'dashboard'}}:{})}:{method:'POST',body:body instanceof FormData?body:JSON.stringify(body),headers:body instanceof FormData?{}:{'content-type':'application/json'},cache:'no-store'});
 const data=await response.json().catch(()=>({error:'Could not read the server response.'}));if(!response.ok)throw Error(data.error||'Request failed.');return data;}
const reload=async()=>{db=await api('catalog')};
function notify(s){const copy=present(s);$('notice').textContent=copy;setTimeout(()=>{if($('notice').textContent===copy)$('notice').textContent=''},4200)}
modal.addEventListener('close',()=>{
 if(modal.open)return;
 disposeDropzonePickers(modal);
 const photo=modal.querySelector('#cms-cover-publish input[type=file]');if(photo)photo.value='';
});
function open(title,body,wide=false){
 disposeDropzonePickers(modal);
 modal.classList.toggle('crm-dialog',wide);
 modal.innerHTML='<div class="head-row"><h2 id="dialog-title">'+esc(present(title))+'</h2>'+button('Close','close','','ghost')+'</div>'+(wide?'<div class="crm-dialog-notice" aria-live="polite"></div>':'')+body;
 initCrm(modal);
 if(!modal.open)modal.showModal();
 mountDropzonePicker(modal.querySelector('#cms-cover-publish input[type=file]'),{locale:uiLocale,count:1,maxBytes:131072});
}
function initCrm(root){
 mountCrmTables(root,{onError:notify,onArchive:(kind,ids,skipped,clear)=>{
  if(ids.length>50){notify('Select at most 50 records to archive at a time.');return;}
  archivePending={kind,ids,clear};
  open('Archive selected records','<p>Archive '+ids.length+' '+(ids.length===1?'record':'records')+'? They will no longer be active, but their saved information and history will remain.</p>'+(skipped?'<p>'+skipped+' already inactive '+(skipped===1?'record will':'records will')+' stay unchanged.</p>':'')+'<form class="actions" id="cms-bulk-confirm"><button type="submit" class="btn">Confirm archive</button>'+button('Cancel','close','','secondary')+'</form>',true);
 }});
}
function openCrmEditor(kind,record){
 cmsEditor=record;cmsEditorKind=kind;
 open(record?'Edit '+(record.display||record.name||record.title||record.username||record.id):'New record',editor(kind,record),true);
 modal.querySelector('input:not([type=hidden]):not([readonly]), textarea, select')?.focus();
}
function navRender(name){
 $('nav').classList.remove('is-open');$('nav').innerHTML=nav.map(([r,n])=>'<a href="'+pagePath(r)+'"'+(name===r?' aria-current="page"':'')+'>'+esc(present(n))+'</a>').join('');
 $('account').innerHTML='<div class="actions">'+button('Menu','menu','aria-controls="nav" aria-expanded="false"','ghost menu-btn')+(user?link(user.role==='admin'?'Admin CMS':'My account',user.role==='admin'?'cms':'profile','ghost')+('<button type="button" class="ghost public-logout" data-action="logout" aria-label="Sign out" title="Sign out">'+crmIcon('logout')+'</button>'):link('Sign in','login','ghost'))+'</div>';
}
function facilityCard(f){const g=f.gallery?.[0];return '<article class="cover-card">'+(g?img(g.src,g.alt,'loading="lazy"'):'')+'<div class="inner">'+badge(f.type)+'<h3>'+esc(f.name)+'</h3><p class="muted">'+esc(f.region)+' · '+esc(f.specialty)+'</p>'+link('View facility and doctors','facility/'+f.id,'secondary')+'</div></article>';}
const articleImage=a=>/^\/api\/cms-cover\?kind=article&id=[A-Za-z0-9_-]{1,50}$/.test(a.image??'')?a.image:/^\/(?:blog-images\/A\d{2}\.svg|blog-photos\/A\d{2,6}\.webp)$/.test(a.image??'')?a.image:'';
const newestArticles=a=>[...a].sort((x,y)=>String(y.publishedAt??'').localeCompare(String(x.publishedAt??'')));
function articlesGrid(a){return '<div class="grid article-grid">'+a.map(x=>{
 const image=articleImage(x);
 return '<article class="cover-card blog-card">'+(image?'<a class="blog-cover-link" href="/article/'+esc(x.id)+'" aria-label="'+esc(x.title)+'">'+img(image,'','loading="lazy" decoding="async" width="960" height="540"')+'</a>':'')+
 '<div class="inner">'+(Arabic?'<div lang="en" dir="ltr">':'')+subgroup(x.category)+'<h3><a href="/article/'+esc(x.id)+'">'+esc(x.title)+'</a></h3><p>'+esc(x.summary)+'</p>'+(Arabic?'</div><span class="badge uc-english-content">بالإنجليزية</span>':'')+link('Read article','article/'+x.id,'secondary')+'</div></article>';
}).join('')+'</div>'}
const hubIcons={
 hospitals:'<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-4h6v4M10 10h4m-2-2v4"/>',
 clinics:'<path d="M3 21h18M5 21V8h14v13M8 8V5h8v3m-4 3v5m-2.5-2.5h5"/>',
 insurance:'<path d="M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>',
 bookings:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"/>',
 profile:'<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>',
 health:'<path d="M7 4h12v17H7zM5 7H3v12m8-9h4m-2-2v4m-2 4h4"/>'
};
const hubSections=[
 ['hospitals','Hospitals','Explore hospitals, departments and specialists.'],
 ['clinics','Clinics','Find outpatient care by specialty and location.'],
 ['insurance','Medical Insurance','Check sample plans, coverage and patient fees.'],
 ['bookings','Reservations','Review your appointments and approval status.'],
 ['profile','Patient & doctor accounts','Manage profiles, reports and sample documents.'],
 ['health','Health record tools','Review lab trends, record sharing and consent.']
];
const heroArt='<div class="hero-visual uc-hero-emblem" aria-hidden="true"><svg viewBox="0 0 520 415" fill="none" focusable="false"><g class="uc-orbits"><path d="M32 208h69m318 0h69M260 28v42m0 277v43"/><circle cx="260" cy="208" r="146" stroke-dasharray="2 7"/><circle cx="260" cy="208" r="138"/><rect x="123" y="71" width="274" height="274" rx="41" transform="rotate(-13 260 208)"/><rect x="123" y="71" width="274" height="274" rx="41" transform="rotate(13 260 208)" stroke-dasharray="2 8"/></g><g class="uc-orbit-points"><circle cx="260" cy="63" r="4"/><circle cx="397" cy="258" r="4"/><circle cx="122" cy="179" r="4"/><circle cx="260" cy="351" r="4"/><path d="M87 88h20m-10-10v20m322 214h20m-10-10v20" stroke="currentColor" stroke-width="1.5"/></g><image href="/favicon.png" x="169" y="117" width="182" height="182"/></svg></div>';
const hubSection=()=>section('<div class="care-hub" aria-labelledby="care-hub-heading"><div class="care-hub-head">'+subgroup('Explore UniCare')+
 '<h2 id="care-hub-heading">Everything in one place</h2><p>Find the right care and manage what comes next.</p></div><div class="care-hub-grid">'+
 hubSections.map(([id,name,description])=>'<a class="care-hub-link" href="'+pagePath(id)+'"><span class="care-hub-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+hubIcons[id]+'</svg></span><span class="care-hub-copy"><strong>'+esc(name)+'</strong><span>'+esc(description)+'</span></span></a>').join('')+'</div></div>');
const insight=(n,label)=>'<div><strong><span class="uc-sr-only">'+n+'</span><span aria-hidden="true" data-insight-count="'+n+'">'+n+'</span></strong><span>'+esc(label)+'</span></div>';
function animateInsights(){
 const band=main.querySelector('.summary-band'), preference=matchMedia('(prefers-reduced-motion: reduce)');
 if(!band||preference.matches||typeof IntersectionObserver!=='function')return;
 const values=[...band.querySelectorAll('[data-insight-count]')].map(node=>[node,Number(node.dataset.insightCount)]);
 const observer=new IntersectionObserver(entries=>{
  if(!entries.some(entry=>entry.isIntersecting))return;
  observer.disconnect();
  const start=performance.now();
  for(const [node] of values)node.textContent='0';
  function frame(now){
   if(!band.isConnected)return;
   const elapsed=preference.matches?1:Math.min((now-start)/920,1);
   const progress=1-(1-elapsed)**3;
   for(const [node,target] of values)node.textContent=String(Math.round(target*progress));
   if(elapsed<1)requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
 },{threshold:.28});
 observer.observe(band);
}
function home(){
 const p=Arabic?{title:ucArabicMetadata['/'][0],body:'اعثر على مقدم الرعاية وراجع تغطية التأمين قبل الحجز.'}:db.pages.find(x=>x.id==='home');
 return '<div class="hero"><div class="shell hero-grid"><div class="hero-copy">'+subgroup('Care navigation for Egypt')+'<h1>'+(Arabic?esc(p.title):'UniCare')+'</h1><p class="lead">'+esc(p?.body||'Find providers and review your coverage before booking.')+'</p><form id="home-search" class="home-search" role="search">'+inp('q','','type="search" aria-label="Search hospitals or clinics" placeholder="Hospital, clinic, doctor or location" maxlength="60"')+'<button type="submit" class="home-search-submit" aria-label="Find care"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10.8" cy="10.8" r="6.2"/><path d="m15.4 15.4 4.1 4.1"/></svg></button></form><div class="home-links">'+link('Browse hospitals','hospitals','card-link')+link('Browse clinics','clinics','card-link')+link('Check insurance','insurance','card-link')+'</div></div>'+heroArt+'</div></div><div class="summary-band"><div class="shell">'+insight(27,'Governorates to filter')+insight(db.facilities.length,'Fictional facilities')+insight(db.articles.length,'Patient education articles')+'</div></div>'+hubSection()+
 '<div class="flat">'+section('<div class="head-row"><div>'+subgroup('Provider directory')+'<h2>Explore sample hospitals and clinics</h2><p class="uc-section-intro">Compare locations, departments and listed doctors before opening a sample calendar.</p></div>'+link('View directory','directory','ghost')+'</div><div class="grid">'+db.facilities.filter(f=>f.type!=='Laboratory').slice(0,3).map(facilityCard).join('')+'</div>')+'</div>'+
 section(subgroup('Insurance and reservations')+'<h2>Know what a booking may cost</h2><div class="two uc-pathways">'+panel('Check a sample plan','<p>See whether a provider is in the sample network and find out when the plan calls for prior approval. A coverage check and an appointment confirmation are separate steps.</p>'+link('Explore insurance','insurance','secondary'))+panel('Compare out-of-network fees','<p>Review the example visit charge and any extra facility fee before you confirm. The estimate shows your portion separately from the amount the sample plan might cover.</p>'+link('Find an appointment','directory','secondary'))+'</div>')+
 '<div class="flat">'+section('<div class="head-row"><div>'+subgroup('Health literacy')+'<h2>From the medical blog</h2><p class="uc-section-intro">Look up questions to ask before a visit, what to bring, and how to share only the health information your care team needs.</p></div>'+link('View all articles','blog','ghost')+'</div>'+articlesGrid(newestArticles(db.articles).slice(0,3)))+'</div>'+
 '<section class="uc-journey-band" aria-labelledby="uc-journey-title"><div class="shell cta-area"><div>'+subgroup('About UniCare')+'<h2 id="uc-journey-title">Built for the patient journey</h2><p>See how provider search, booking and coverage checks fit together, or ask us a question about the website.</p></div><div class="actions">'+link('About Us','about','ghost')+link('Contact Us','contact')+'</div></div></section>';
}
function directory(kind){
 const matches=db.facilities.filter(f=>(kind==='directory'||f.type===(kind==='hospitals'?'Hospital':'Clinic'))&&(!search.region||f.region===search.region)&&(!search.specialty||f.specialty===search.specialty)&&(!search.q||[f.name,f.region,f.district,f.specialty,...db.doctors.filter(d=>d.facility===f.id).map(d=>d.display)].some(x=>typeof x==='string'&&(x.toLowerCase().includes(search.q.toLowerCase())||present(x).toLowerCase().includes(search.q.toLowerCase())))));
 return mast('Provider directory',kind==='hospitals'?'Hospitals':kind==='clinics'?'Clinics':'Find hospitals and clinics','Filter by name, governorate or specialty. All entries are fictional.')+section(arabicInfo('أسماء مقدمي الرعاية والبيانات التجريبية قد تظهر باللغة الإنجليزية.')+'<form id="directory-filter" class="filter-compact">'+field('Search',inp('q',search.q,'maxlength="60" placeholder="Provider, doctor or location"'))+field('Governorate',sel('region',opt('','All governorates')+listOpt(regions,search.region)))+field('Specialty',sel('specialty',opt('','All specialties')+listOpt(specs,search.specialty)))+'<button class="btn">Search</button></form><div class="head-row"><h2>'+matches.length+' sample results</h2>'+button('Clear filters','clear','','ghost')+'</div><div class="grid">'+(matches.map(facilityCard).join('')||msg('No matching sample providers. Try a different location or clear filters.'))+'</div>');
}
function facility(id){const f=db.facilities.find(x=>x.id===id);if(!f)throw Error('Facility not found.');
 return mast(f.type,f.name,f.region+' · '+f.specialty+' · Fictional listing')+section('<div class="split"><div><h2>Facility details</h2><p>'+esc(f.description)+'</p><p><strong>Area:</strong> '+esc(f.district||f.region)+'<br><strong>Opening hours:</strong> '+esc(f.hours||'See the sample calendar.')+'</p><p><strong>Services:</strong> '+esc((f.services??[]).join(', ')||f.specialty)+'</p><p><strong>Sample networks:</strong> '+esc(db.insurers.filter(i=>f.net?.includes(Number(i.id))).map(x=>x.plan).join(', ')||'No network match')+'</p></div><div class="rounded-hero"><h2>Booking at this facility</h2><p>Select a doctor below and compare your coverage before confirming a reservation.</p>'+link('Review an insurance plan','insurance','secondary')+'</div></div><h2>Image gallery</h2><p class="hint">Illustrative photos. They do not show the fictional facility.</p><div class="gallery">'+(f.gallery??[]).map(g=>'<figure>'+img(g.src,g.alt,'loading="lazy"')+'</figure>').join('')+'</div><h2>Doctors at this facility</h2><div class="grid">'+db.doctors.filter(d=>d.facility===id).map(d=>panel(d.display,'<p>'+esc(d.specialty)+'</p>'+link('View profile and calendar','doctor/'+d.id,'secondary'))).join('')+'</div>');
}
async function doctor(id){const d=db.doctors.find(x=>x.id===id);if(!d)throw Error('Doctor not found.');const f=db.facilities.find(x=>x.id===d.facility),{slots}=await api('availability?doctor='+encodeURIComponent(id));
 const groups=Object.groupBy(slots,s=>s.date);
 return mast('Fictional doctor profile',d.display,d.specialty+' · '+(f?.name||'Sample facility'))+section('<div class="split"><div><h2>About the doctor</h2><p>'+esc(d.bio)+'</p>'+link('View facility','facility/'+d.facility,'secondary')+'</div><article class="panel soft"><h3>How booking works</h3><p>Select an available slot, pick a plan or self-pay, review the total and confirm.</p></article></div><h2>Availability calendar</h2><p class="hint">Cairo local time. Test slots only.</p><div class="calendar">'+(Object.entries(groups).map(([day,items])=>panel(dateText(day),items.map(s=>button(s.time,'choose-slot','data-id="'+esc(s.id)+'" data-doctor="'+esc(d.id)+'" data-day="'+esc(day)+'"','ghost')).join(''))).join('')||msg('No sample slots are available.'))+'</div>');
}
const plans=(v='')=>opt('','Select a plan',v)+db.insurers.map(i=>opt(i.id,i.plan+' · '+i.name,v)).join('')+opt('self','Self-pay',v);
const checkLine=(name,label,checked=false)=>'<label class="checkline field"><input type="checkbox" name="'+name+'" '+(checked?'checked':'')+'><span>'+esc(label)+'</span></label>';
function insurance(){return mast('Medical insurance','Find an insurer and check your coverage','Company and plan names are fictional. No insurer is contacted.')+section('<div class="grid">'+db.insurers.map(i=>panel(i.name,badge(i.plan))).join('')+'</div><div class="section two"><article class="panel"><h2>Check an insurance plan</h2><form id="insurance-quote" class="stack">'+field('Facility',sel('facility',db.facilities.map(f=>opt(f.id,f.name)).join('')))+field('Insurance plan',sel('plan',plans()))+'<button class="btn">Check coverage</button><div id="quote-result" aria-live="polite"></div></form></article><article class="panel soft"><h2>National-ID lookup</h2><p>Restricted to the demo insurer role. Only the supplied fictional reference is accepted. The patient must grant consent.</p>'+(user?.role==='insurer'?'<form id="lookup" class="stack">'+field('Fictional national-ID reference',sel('id',opt('','Select the test ID')+opt('UC-DEMO-0001')))+'<button class="btn">Find sample patient</button><div id="lookup-result" aria-live="polite"></div></form>':link('Sign in to test lookup','login','secondary'))+'</article></div>')}
function quoteMarkup(q){return '<div class="notice-box">'+badge(q.status)+'<p><strong>'+esc(q.plan)+'</strong> · '+esc(q.approval)+'</p><div class="price-grid"><div>Facility fee<strong>'+money(q.base)+'</strong></div><div>Extra fee<strong>'+money(q.extra)+'</strong></div><div>Estimated patient total<strong>'+money(q.patient)+'</strong></div></div><p class="hint">Fictional estimate. A booking does not guarantee payment or approval.</p></div>'}
function slotDialog(slot,doctor,day,time){
 const d=db.doctors.find(x=>x.id===doctor),f=db.facilities.find(x=>x.id===d?.facility);if(!d||!f)return;
 if(user?.role!=='patient'){open('Patient sign-in required','<p>Sign in or register as a demo patient, then select a slot.</p>'+link('Sign in','login'));return;}
 booking={slot,doctor,facility:f.id,key:crypto.randomUUID()};open('Review reservation','<p>'+esc(d.display)+' · '+esc(f.name)+'<br>'+esc(dateText(day))+' · '+esc(time)+' Cairo local time</p><form id="reserve" class="stack">'+field('Insurance company and plan, or self-pay',sel('plan',plans()))+field('Synthetic membership reference (insured bookings)',inp('member','','autocomplete="off" placeholder="From My Profile" maxlength="32"'))+'<div id="booking-quote" aria-live="polite"></div>'+button('Review coverage and fees','quote-booking')+'<div id="booking-final"></div></form>');
}
let resetFlow={challenge:'',message:'',complete:false},enrollmentChallenge='';
const recoveryPasswordInput=(name,autocomplete)=>inp(name,'','type="password" required minlength="16" maxlength="100" autocomplete="'+autocomplete+'"');
const recoveryEmailInput=()=>inp('email','','type="email" required maxlength="180" autocomplete="email" placeholder="you@example.com"');
const recoveryCodeInput=()=>inp('code','','required inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="one-time-code" placeholder="00000000"');
const recoveryAlert=()=>'<p class="hint" id="recovery-error" aria-live="polite"></p>';
async function resetPassword(){
 const gate=await api('password-recovery').catch(()=>({enabled:false}));
 const start='<form id="recovery-reset-start" class="stack">'+field('Demo username',inp('alias','','required maxlength="64" autocomplete="username"'))+field('Verified recovery email',recoveryEmailInput())+'<button class="btn">Send verification code</button>'+recoveryAlert()+'</form>';
 const finish='<p>'+esc(resetFlow.message)+'</p><form id="recovery-reset-finish" class="stack">'+field('Eight-digit verification code',recoveryCodeInput())+field('New password',recoveryPasswordInput('password','new-password'))+field('Confirm new password',recoveryPasswordInput('confirmPassword','new-password'))+'<button class="btn">Reset password</button>'+recoveryAlert()+'</form>'+button('Start over','recovery-restart','','ghost');
 const status=resetFlow.complete?msg('Your password was reset and previous sessions were signed out.'):!gate.enabled?msg('Email recovery is not enabled yet. Contact your UniCare demo administrator for help.'):resetFlow.challenge?finish:start;
 return mast('Account security','Reset your password','Recover your access with a verified email.')+section('<article class="panel form-box"><h2>Password recovery</h2>'+status+'<div class="actions">'+link('Back to sign in','login','ghost')+'</div></article>');
}
function showEnrollment(confirm=false,message=''){
 const body=confirm?'<p>'+esc(message)+'</p><form id="recovery-enroll-finish" class="stack">'+field('Eight-digit verification code',recoveryCodeInput())+'<button class="btn">Verify email</button>'+recoveryAlert()+'</form>':
  '<p>This email is used for account recovery, not as a medical contact. Adding a different verified email replaces your previous recovery address.</p><form id="recovery-enroll-start" class="stack">'+field('Recovery email',recoveryEmailInput())+field('Current password',recoveryPasswordInput('password','current-password'))+'<button class="btn">Send verification code</button>'+recoveryAlert()+'</form>';
 open('Recovery email',body);modal.querySelector('input')?.focus();
}
function login(){return mast('Private demo access','Sign in to UniCare','Use test credentials only. Do not reuse a personal password.')+section('<div class="two"><div class="panel"><h2>Sign in</h2><form id="login" class="stack">'+field('Demo username',inp('username','','required autocomplete="username" placeholder="demo-patient"'))+field('Demo password',inp('password','','required type="password" autocomplete="current-password"'))+checkLine('remember','Remember me on this device')+'<button class="btn">Sign in</button>'+link('Forgot password?','reset-password','ghost')+'</form></div><div class="panel soft"><h2>Test accounts</h2><p>Patient: <strong>demo-patient</strong><br>Doctor: <strong>demo-doctor</strong><br>Insurance reviewer: <strong>demo-insurance</strong><br>Enter the demo password supplied by the site administrator.</p><p>Don’t have a test login?</p>'+link('Register a test account','register','secondary')+'</div></div>')}
function register(){return mast('Private demo access','Register a test account','Use a fictitious username. We do not collect names, emails or national IDs.')+section('<form id="register" class="panel form-box stack">'+field('Test username',inp('username','','required pattern="demo-[a-z][a-z0-9-]{2,30}" placeholder="demo-cobalt"'))+field('Account type',sel('role',opt('patient','Patient')+opt('doctor','Doctor')))+field('Unique demo password',inp('password','','required type="password" minlength="16" maxlength="100" autocomplete="new-password"'))+'<p class="hint">Use a password created for this demo, not a personal password.</p><button class="btn">Register demo account</button></form>')}
const signin=(name)=>mast('Private demo access',name,'Sign in with a test account to continue.')+section(link('Sign in','login'));
const profileLabels={avatar:'Main portrait',district:'Residential district',contact:'Contact channel',emergency:'Emergency contact',ageBand:'Age group',allergies:'Allergy summary',medicines:'Medication summary',history:'Visit history',qualification:'Qualification',credentialStatus:'Credential review',consultation:'Consultation format',plan:'Assigned plan',status:'Membership status',period:'Benefit period'};
const benefitLabels={company:'Assigned company',plan:'Insurance plan',member:'Synthetic membership reference',status:'Effective status',start:'Effective from',end:'Effective through',benefit:'Coverage estimate',limit:'Benefit limits',exclusions:'Exclusions',preapproval:'Prior approval',outside:'Out-of-network rule'};
function profileFacts(values,labels){
 return '<dl class="profile-facts">'+Object.entries(labels).map(([k,label])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(values[k]||'Not supplied')+'</dd></div>').join('')+'</dl>';
}
function dataTable(headings,rows,label){
 const head=headings.map(h=>'<th scope="col">'+esc(h)+'</th>').join('');
 return '<div class="data-scroll" role="region" tabindex="0" aria-label="'+esc(label)+'"><table><caption>'+esc(label)+'</caption><thead><tr>'+head+'</tr></thead><tbody>'+rows.map(cells=>'<tr><th scope="row">'+cells[0]+'</th>'+cells.slice(1).map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function documentTable(detail,admin){
 const cats={report:'Visit report',lab:'Lab result',credential:'Professional credential'};
 if(!detail.documents.length)return msg('No sample documents on file.');
 const heads=['Document','Category','Added','Format'];
 if(admin)return crmTable('documents-'+(cmsEditor?.id||'profile'),{label:'Document metadata',headers:heads,rows:detail.documents.map(d=>({id:d.id,cells:[d.name,cats[d.template]||'Sample document',d.created.slice(0,10),'Sample text']}))});
 heads.push('Action');
 return dataTable(heads,detail.documents.map(d=>{
  const cells=[esc(d.name),esc(cats[d.template]||'Sample document'),esc(d.created.slice(0,10)),'Sample text'];
  if(!admin)cells.push(button('View sample document','view-doc','data-id="'+esc(d.id)+'"','ghost'));
  return cells;
 }),'Document register');
}
function profileEdit(detail){
 const {editable,values}=detail;
 if(!editable.length)return '';
 const controls=editable.map(k=>{
  const options=detail.choices[k].map(v=>opt(v,k==='plan'?(db.insurers.find(i=>i.id===v)?.plan||'Unavailable plan'):v,values[k])).join('');
  return field(profileLabels[k],sel(k,opt('','Not supplied',values[k])+options));
 }).join('');
 return '<details class="uc-profile-edit"><summary>Edit sample details</summary><form id="private-profile" class="stack">'+controls+'<button class="btn">Save profile details</button></form></details>';
}
function profileCard(detail,admin){
 const {values,role}=detail;
 const image=img('/avatar-'+values.avatar.toLowerCase()+'.svg','Fictional '+role+' portrait for '+detail.display,'width="80" height="80"');
 const primary=Object.fromEntries(Object.entries(profileLabels).filter(([k])=>Object.hasOwn(values,k)&&!['avatar','plan','status','period'].includes(k)));
 const affiliations=detail.affiliations.map(x=>esc(x.specialty)+' · '+esc(x.facility)+'<br>Next available: '+esc(x.next)).join('<br>');
 return '<article class="panel profile-card"><div class="portrait-heading">'+image+'<div>'+subgroup('Synthetic profile')+'<h2>'+esc(detail.display)+'</h2><p>'+esc(role)+'</p></div></div>'+profileFacts(values,primary)+(role==='doctor'?'<h3>Clinical affiliations</h3><p>'+(affiliations||'No linked directory listing.')+'</p>':'')+(role==='patient'?'<h3>Assigned insurance</h3>'+(detail.coverage?profileFacts(detail.coverage,benefitLabels):msg('No insurance company or plan assigned.'))+'<p class="hint">Fictional benefits. Booking checks this assignment for the selected appointment date. The final split depends on the facility network.</p>':'')+
 profileEdit(detail)+(admin?'<h3>Document metadata</h3>'+documentTable(detail,true):'')+'</article>';
}

let profileSection='overview';
const profileRoles={patient:'Patient',doctor:'Doctor',admin:'Administrator',facility:'Facility manager',insurer:'Insurer'};
const rolePortrait=detail=>{
 const avatar=String(detail?.values?.avatar||'').toLowerCase();
 return ['harbor','sage','coral','indigo'].includes(avatar)?'/avatar-'+avatar+'.svg':'';
};
function accountTabs(items){
 return '<div class="uc-profile-tabs" role="tablist" aria-label="Profile sections">'+items.map(([id,label])=>'<button type="button" data-profile-tab="'+id+'" id="uc-profile-tab-'+id+'" role="tab" aria-controls="uc-profile-panel-'+id+'" aria-selected="'+(id===profileSection)+'" tabindex="'+(id===profileSection?'0':'-1')+'">'+esc(label)+'</button>').join('')+'</div>';
}
function accountPanel(id,body){
 return '<div class="uc-profile-tabpanel" id="uc-profile-panel-'+id+'" role="tabpanel" aria-labelledby="uc-profile-tab-'+id+'" tabindex="0"'+(id===profileSection?'':' hidden')+'>'+body+'</div>';
}
function mountAccountProfile(root){
 const bar=root.querySelector('.uc-profile-tabs');if(!bar)return;
 const tabs=[...bar.querySelectorAll('[data-profile-tab]')];
 function select(tab){
  profileSection=tab.dataset.profileTab;
  for(const control of tabs){
   const active=control===tab;control.setAttribute('aria-selected',String(active));control.tabIndex=active?0:-1;
   root.querySelector('#'+control.getAttribute('aria-controls')).hidden=!active;
  }
  tab.focus();
 }
 bar.addEventListener('click',event=>{const tab=event.target.closest('[data-profile-tab]');if(tab)select(tab)});
 bar.addEventListener('keydown',event=>{
  const index=tabs.indexOf(event.target);if(index<0)return;
  const next={ArrowRight:(index+1)%tabs.length,ArrowLeft:(index+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
  if(next!==undefined){event.preventDefault();select(tabs[next]);}
 });
}
function profileDocuments(detail,role){
 const categories=role==='doctor'?['credential']:['report','lab'];
 const names={report:'Visit report',lab:'Lab result',credential:'Professional credential'};
 return '<article class="panel"><h2>Reports and documents</h2>'+documentTable(detail,false)+'</article>'+
 '<article class="panel"><h2>Upload a sample document</h2><p>Download a UniCare template, then upload that unchanged file. Real health records, scans and credential files are rejected.</p><div class="actions">'+categories.map(k=>'<a href="/api/template?kind='+k+'" download>'+names[k]+' template</a>').join('')+'</div><form id="upload" class="stack">'+field('Sample template',sel('kind',categories.map(k=>opt(k,names[k])).join('')))+field('Choose sample file','<input type="file" name="file" accept=".txt" required>')+'<button class="btn">Upload sample file</button></form></article>';
}
async function profile(){
 if(!user)return signin('My profile');
 const p=await api('profile'),role=p.user.role,patient=role==='patient',doctor=role==='doctor',admin=role==='admin';
 const detail=patient||doctor?await api('profile-detail'):null;
 const recovery=await api('password-recovery').catch(()=>({enabled:false}));
 const roleName=profileRoles[role]||'Member',portrait=p.hasAvatar?'/api/profile-avatar':rolePortrait(detail);
 const initials=p.user.display.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();
 const identity=portrait?img(portrait,'','width="96" height="96"'):('<span aria-hidden="true">'+esc(initials)+'</span>');
 const menu=[['overview','Overview']];
 if(detail)menu.push(['about','About']);
 if(detail||p.documentPilot)menu.push(['documents','Reports & documents']);
 if(patient)menu.push(['coverage','Insurance']);
 if(doctor)menu.push(['availability','Availability']);
 if(role==='facility')menu.push(['network','Network & pricing']);
 if(!menu.some(([id])=>id===profileSection))profileSection='overview';
 const account={role:roleName,alias:p.user.username};if(p.syntheticId)account.reference=p.syntheticId;
 if(detail)account.documents=String(detail.documents.length);
 const summaryLabels={role:'Account role',alias:'Sign-in alias',reference:'Sample reference',documents:'Sample documents'};
 const copy={patient:'Review your profile, insurance assignment and sample records.',doctor:'Manage the details, credentials and availability linked to your account.',admin:'Open the CRM to manage the directory, publishing and administration.',facility:'Manage your facility’s network participation and reservation settings.',insurer:'Review reservations routed to your insurer account.'}[role]||'Review your private UniCare account settings.';
 const quick=(admin?link('Open Admin CRM','cms','btn'):link('View reservations','bookings','btn'))+
  (detail?link('Health record tools','health','secondary'):'')+button('Sign out','logout','','ghost');
 const facts=detail?Object.fromEntries(Object.entries(profileLabels).filter(([k])=>Object.hasOwn(detail.values,k)&&!['avatar','plan','status','period','allergies','medicines','history'].includes(k))):null;
 let about='',avatarForm=p.avatarEnabled?'<form id="profile-avatar-upload" class="stack">'+field(uiLocale==='ar'?'صورة الملف الشخصي':'Profile photo','<input name="photo" type="file" accept=".png,.jpg,.jpeg" required>')+'<button class="btn">'+(uiLocale==='ar'?'رفع الصورة':'Upload photo')+'</button></form>'+(p.hasAvatar?'<form id="profile-avatar-remove"><button class="secondary">'+(uiLocale==='ar'?'إزالة الصورة':'Remove photo')+'</button></form>':''):'',workspace=accountPanel('overview','<article class="panel"><h2>Account overview</h2><p>'+esc(copy)+'</p>'+profileFacts(account,summaryLabels)+avatarForm+'</article>');
 if(detail){
  const sensitive={allergies:profileLabels.allergies,medicines:profileLabels.medicines,history:profileLabels.history};
  about='<article class="panel"><h2>Profile details</h2>'+profileFacts(detail.values,facts)+(patient?'<h3>Sample health summary</h3>'+profileFacts(detail.values,sensitive):'')+
  (doctor?'<h3>Clinical affiliations</h3>'+(detail.affiliations.length?'<ul class="uc-profile-affiliations">'+detail.affiliations.map(x=>'<li><strong>'+esc(x.specialty)+'</strong><span>'+esc(x.facility)+'</span><small>Next available: '+esc(x.next)+'</small></li>').join('')+'</ul>':msg('No linked directory listing.')):'')+profileEdit(detail)+'</article>';
  workspace+=accountPanel('about',about);
 }
 if(detail||p.documentPilot)workspace+=accountPanel('documents',(p.documentPilot?profileFilesMarkup(role,uiLocale,p.liveDocumentUploads===true):'')+(detail&&!p.liveDocumentUploads?profileDocuments(detail,role):''));
 if(patient){
  const insurance=detail.coverage?profileFacts(detail.coverage,benefitLabels):msg('No insurance company or plan assigned.');
  workspace+=accountPanel('coverage','<article class="panel"><h2>Assigned insurance</h2>'+insurance+'<p class="hint">Sample benefits only. Booking checks your assignment for the appointment date and facility network.</p></article>'+
   panel('Insurance lookup consent','<p>Allow the demo insurer to see your limited coverage profile. This does not share your documents.</p>'+button(p.user.lookup?'Revoke sample consent':'Grant sample consent','consent','data-allow="'+(!p.user.lookup)+'"')));
 }
 if(doctor)workspace+=accountPanel('availability',await calendarPanel(p.doctors.filter(d=>d.active)).catch(()=>msg('The availability calendar is temporarily unavailable. Refresh to try again.')));
 if(role==='facility')workspace+=accountPanel('network',await managerSettings().catch(()=>msg('Facility settings are temporarily unavailable.')));
 const side=detail?panel(patient?'At a glance':'Professional details',profileFacts(patient?(detail.coverage??{}):detail.values,patient?{company:'Insurance company',plan:'Plan',status:'Coverage status'}:{qualification:'Qualification',credentialStatus:'Credential review',consultation:'Consultation format'})):'';
 return '<div class="shell uc-profile"><div class="uc-profile-head"><div class="uc-profile-identity"><div class="uc-profile-avatar">'+identity+'</div><div class="uc-profile-name">'+subgroup('My profile')+'<h1>'+esc(p.user.display)+'</h1><p>'+esc(roleName)+' · '+esc(p.user.username)+'</p></div></div><div class="actions">'+quick+'</div></div>'+accountTabs(menu)+'<div class="uc-profile-layout"><div class="uc-profile-main">'+workspace+'</div><aside class="uc-profile-side" aria-label="Account information">'+side+
 '<article class="panel"><h2>Account tools</h2><div class="uc-profile-tools">'+(admin?link('Manage UniCare','cms','ghost'):link('Reservation management','bookings','ghost'))+(detail?link('Health record tools','health','ghost'):'')+link('Back to website','home','ghost')+'</div></article>'+(recovery.eligible?panel('Account security',('<p>'+ (recovery.verified?'A recovery email is verified.':'Add a verified email to reset your password.')+'</p>'+button(recovery.verified?'Change recovery email':'Add recovery email','recovery-enroll','','secondary'))):'')+'</aside></div></div>';
}
async function health(){
 if(!['patient','doctor'].includes(user?.role))return signin('Health record tools');
 const response=await api('health');const docs=response.docs??response.shared??[];
 const entries=docs.map(d=>'<div class="entry"><h3>'+esc(d.name)+'</h3><p>'+esc(d.created.slice(0,10))+' · Page 1</p><div class="actions">'+button('Open source','health-action','data-kind="view" data-id="'+esc(d.id)+'"','ghost')+button('Ask sample assistant','health-action','data-kind="answer" data-id="'+esc(d.id)+'"')+(user.role==='patient'?button('Extract sample text','health-action','data-kind="extract" data-id="'+esc(d.id)+'"','ghost'):'')+'</div></div>').join('');
 return mast('Patient records','Health record tools','Run sample document extraction, ask source-linked questions, and review database-backed sharing controls.')+section('<div class="two"><article class="panel"><h2>'+(user.role==='patient'?'My record timeline':'Records shared with me')+'</h2>'+(entries||msg('No sample documents to show. A doctor needs patient permission.'))+(user.role==='patient'?link('Upload a sample document','profile','secondary'):'')+'</article><article class="panel soft"><h2>Sharing and emergency summary</h2><p>Grant or revoke access to the seeded demo doctor. Insurance lookup consent is separate.</p>'+(response.canShare?button(response.sharing?'Revoke doctor access':'Share with demo doctor','health-action','data-kind="share" data-allow="'+!response.sharing+'"'):'')+(user.role==='patient'?button('Open sample emergency summary','health-action','data-kind="emergency"','ghost'):'')+'</article></div>');
}
const egp=cents=>money((cents??0)/100);
const actionNames={cancel:'Cancel appointment',reschedule:'Reschedule',attend:'Mark attended','no-show':'Mark no-show',approve:'Approve authorization',deny:'Deny authorization',claim:'Submit demo claim',settle:'Settle demo claim',collect:'Record simulated payment',refund:'Record simulated refund'};
let bookingFilters={},calendarDoctor='',weekStart='',reservationRows=[];
const cairoDate=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function addDays(day,n){const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+n);return date.toISOString().slice(0,10);}
function priceDetails(q){
 return profileFacts({base:egp(q.base),eligible:q.eligible==null?'Unavailable':egp(q.eligible),percent:q.percent==null?'Historical estimate':q.percent+'%',insurer:egp(q.insurer),extra:egp(q.extra),due:egp(q.due)},{
 base:'Facility fee',eligible:'Eligible amount',percent:'Coverage',insurer:'Estimated insurer share',extra:'Facility surcharge',due:'Patient total'});
}
async function calendarPanel(doctors){
 if(!doctors.length)return msg('No active doctor listing is linked to this account.');
 if(!doctors.some(d=>d.id===calendarDoctor))calendarDoctor=doctors[0].id;
 weekStart=weekStart||cairoDate();
 const {slots}=await api('calendar?doctor='+encodeURIComponent(calendarDoctor)+'&date='+weekStart);
 const days=Array.from({length:7},(_,i)=>addDays(weekStart,i));
 const grid=days.map(day=>'<section class="calendar-day"><label><input type="checkbox" name="days" value="'+day+'"> '+esc(dateText(day))+'</label>'+slots.filter(s=>s.date===day).map(s=>'<div class="calendar-slot">'+esc(s.time)+' <strong>'+esc(s.state)+'</strong>'+(s.reservation?button('Appointment','calendar-detail','data-id="'+esc(s.reservation)+'"','ghost'):'')+'</div>').join('')+'</section>').join('');
 const choices=doctors.map(d=>opt(d.id,d.display+' · '+(db.facilities.find(f=>f.id===d.facility)?.name||'Unlisted facility'),calendarDoctor)).join('');
 const slotTable=user.role==='admin'?crmTable('calendar-'+calendarDoctor,{label:'Availability slots',headers:['Date','Time (Cairo)','Status'],rows:slots.map(s=>({
  id:s.id,cells:[s.date,s.time,s.state],actions:s.reservation?button('Appointment','calendar-detail','data-id="'+esc(s.reservation)+'"','ghost'):button('Edit slot','cms-edit-slot','data-date="'+esc(s.date)+'" data-time="'+esc(s.time)+'" data-doctor="'+esc(calendarDoctor)+'" data-state="'+esc(s.state)+'"','secondary')
 }))}):'';
 return '<section class="panel"><h2>Availability calendar</h2><p>Africa/Cairo · Available times can be reserved. Blocked times stay private. Booked times open the appointment.</p><form id="calendar-week" class="filter-compact">'+field('Doctor and facility',sel('doctor',choices))+field('Week starting',inp('day',weekStart,'type="date" required'))+'<button class="btn">Show week</button></form><form id="calendar-update"><div class="week-grid">'+grid+'</div><div class="filter-compact">'+field('Time in Cairo',inp('time','10:30','type="time" required'))+field('Selected dates',sel('action',opt('open','Open time')+opt('block','Block time')))+'<button class="btn">Apply to selected dates</button></div></form></section>'+slotTable;
}
async function managerSettings(){
 const f=await api('facility-settings');
 return panel(f.name,'<form id="facility-settings" class="stack"><h3>Network and pricing</h3>'+db.insurers.map(i=>checkLine('network-'+i.id,i.name+' · '+i.plan,f.net.includes(Number(i.id)))).join('')+field('Out-of-network surcharge (EGP)',inp('fee',f.outFee,'type="number" min="0" max="10000" step="1" required'))+'<button class="btn">Save facility settings</button></form><p>New quotes use these settings. Confirmed receipts keep their original split.</p>');
}
function organizationSetup(){
 return panel('Facility manager access','<form id="manager-setup" class="stack">'+field('Organization account alias',inp('username','','required placeholder="demo-org-harbor" pattern="demo-org-[a-z0-9-]{3,24}"'))+field('Assigned hospital or clinic',sel('facility',db.facilities.map(f=>opt(f.id,f.name)).join('')))+'<button class="btn">Create manager account</button></form><p>Copy the unique password shown once and deliver it privately to the designated manager.</p>');
}
function receiptDetail(b){
 const entries=(b.entries||[]).map(e=>'<li>'+esc(e.at)+' · '+esc(actionNames[e.action])+' · '+egp(e.amount)+'</li>').join('');
 const history=(b.events||[]).map(e=>'<li>'+esc(e.at)+' · '+esc(e.role)+' · '+esc(actionNames[e.action]||e.action)+'</li>').join('');
 return '<p>'+esc(b.facilityName)+' · '+esc(b.doctorName)+'<br>'+esc(b.date)+' · '+esc(b.time)+' Africa/Cairo</p>'+priceDetails(b.receipt)+'<p>'+esc(b.plan)+' · '+esc(b.coverageStatus)+' · '+esc(b.approval)+' · '+esc(b.claim)+'</p><p>Estimate recorded: '+esc(b.receipt.at||'Historical reservation')+'</p><p>Simulated net paid: '+egp(b.financial.paid)+' · Balance: '+egp(b.financial.balance)+'</p>'+(entries?'<h3>Financial entries</h3><ul>'+entries+'</ul>':'')+(history?'<details><summary>Reservation history</summary><ul>'+history+'</ul></details>':'')+'<p class="hint">Demo estimates only. No actual coverage or payment.</p>';
}
async function reservationsPanel(){
 const {bookings}=await api('bookings');reservationRows=bookings;
 const filtered=bookings.filter(b=>Object.entries(bookingFilters).every(([k,v])=>!v||(k==='payment'?b.financial.status:b[k])===v));
 const sum=fn=>filtered.reduce((total,b)=>total+(b.qaFixture?0:fn(b)),0);
 const controls=[['facilityName','Facility'],['doctorName','Doctor'],['status','Reservation status'],['payment','Payment status']].map(([k,label])=>field(label,sel(k,opt('','All')+[...new Set(bookings.map(b=>k==='payment'?b.financial.status:b[k]))].sort().map(v=>opt(v,v,bookingFilters[k])).join('')))).join('');
 const filter='<form id="booking-filter" class="filter-compact">'+controls+field('Visit date',inp('date',bookingFilters.date,'type="date"'))+'<button class="btn">Apply filters</button></form>';
 const cards=filtered.map(b=>panel(b.doctorName,'<p>'+esc(b.facilityName)+' · '+esc(b.date)+' · '+esc(b.time)+' Africa/Cairo</p><p>'+esc(b.status)+' · '+esc(b.financial.status)+' · Patient total '+egp(b.receipt.due)+'</p><div class="actions">'+button('View receipt','receipt','data-id="'+esc(b.id)+'"','ghost')+b.actions.map(k=>button(actionNames[k],'manage-booking','data-id="'+esc(b.id)+'" data-step="'+k+'"','secondary')).join('')+'</div>')).join('');
 const metrics=['admin','facility'].includes(user.role)?profileFacts({expected:egp(sum(b=>b.financial.target)),paid:egp(sum(b=>b.financial.paid)),due:egp(sum(b=>Math.max(0,b.financial.balance))),refund:egp(sum(b=>Math.max(0,-b.financial.balance))),insurer:egp(sum(b=>['Cancelled','No show'].includes(b.status)?0:b.receipt.insurer)),settled:egp(sum(b=>b.claim==='Paid (demo)'?b.receipt.insurer:0))},{expected:'Patient charges after voids',paid:'Net simulated receipts',due:'Patient outstanding',refund:'Refunds due',insurer:'Estimated insurer share',settled:'Settled demo claims'}):'';
 const body=user.role==='admin'?crmTable('reservations',{label:'Reservations and claims',headers:['Doctor','Facility','Date','Time (Cairo)','Reservation','Payment','Claim','Patient total (EGP)'],rows:filtered.map(b=>({
  id:b.id,cells:[b.doctorName,b.facilityName,b.date,b.time,b.qaFixture?'Simulated · '+b.status:b.status,b.financial.status,b.claim,b.receipt.due/100],
  actions:button('Open reservation','crm-booking','data-id="'+esc(b.id)+'"','secondary')
 }))}):'<div class="book-list">'+(cards||msg('No reservations match this selection.'))+'</div>';
 return '<section><h2>Reservations and financials</h2><p>Cancel or move a confirmed appointment before its Cairo start time. Moves retain the doctor and original estimate. Cancel and rebook to change provider or policy.</p>'+(bookings.some(b=>b.qaFixture)?'<p class="hint">Read-only simulated reservations are shown in the table, but are excluded from the financial totals.</p>':'')+filter+metrics+body+'</section>';
}
async function bookingsPage(){if(!user)return signin('Reservations');return mast('Reservation management','Reservations','Review appointments and simulated receipts.')+section(await reservationsPanel());}

function about(){const p=Arabic?{title:ucArabicMetadata['/about'][0],body:ucArabicMetadata['/about'][1]}:db.pages.find(x=>x.id==='about');return mast('UniCare Egypt',p?.title||'About Us',p?.body)+section('<div class="two">'+panel('Everything starts with finding care','<p>Review a sample facility, choose a doctor, and check your plan before reserving.</p>'+link('Find care','directory','secondary'))+panel('Designed around privacy','<p>This demo uses synthetic data. Browser sessions and server-side permissions restrict access to demo profiles. A production implementation needs separate legal, clinical and security review.</p>')+'</div>')}
function contact(){const p=Arabic?{title:ucArabicMetadata['/contact'][0]}:db.pages.find(x=>x.id==='contact');return mast('Contact Us',p?.title||'Contact Us','General enquiries, website feedback and partnerships.')+section(enquiryMarkup()+'<details class="panel uc-contact-sample"><summary>Try the fictional CMS enquiry</summary><form id="contact" class="form-box stack">'+field('Sample enquiry type',sel('topic',['Directory feedback','Demo access','Partnership enquiry'].map(x=>opt(x)).join('')))+'<p>This separate sample only saves a fictional category in the demo CMS. It does not send email.</p><button class="btn">Submit sample enquiry</button><div id="contact-result" aria-live="polite"></div></form></details>')}
function blog(){const cats=[...new Set(db.articles.map(a=>a.category))].sort(),a=db.articles.filter(a=>(!blogSearch.category||a.category===blogSearch.category)&&(!blogSearch.q||(a.title+' '+a.summary).toLowerCase().includes(blogSearch.q.toLowerCase())));return mast('Patient education','Medical blog','Practical, sourced guides for navigating care. General education only, not personal medical advice.')+section(arabicInfo('المقالات المنشورة متاحة حاليًا باللغة الإنجليزية. استخدم كلمات إنجليزية عند البحث.')+'<form id="blog-filter" class="filter-compact">'+field('Search articles',inp('q',blogSearch.q,'maxlength="60" placeholder="e.g. appointments"'))+field('Category',sel('category',opt('','All categories')+listOpt(cats,blogSearch.category)))+'<button class="btn">Search blog</button></form><h2>'+a.length+' articles</h2>'+(a.length?articlesGrid(newestArticles(a)):msg('No matching articles.')));}
async function article(id){
 const a=await api('article?id='+encodeURIComponent(id)),image=articleImage(a);
 const primary=/^https:\/\//.test(a.source??'')?'<a href="'+esc(a.source)+'" target="_blank" rel="noopener noreferrer">Read the primary source</a>':'';
 const stamp=a.reviewedAt?'<p class="article-date">Sources checked <time datetime="'+esc(a.reviewedAt)+'">'+esc(new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(a.reviewedAt+'T12:00:00Z')))+'</time></p>':'';
 const credit=/^https:\/\/www\.pexels\.com\/photo\/[a-z0-9-]+-\d+\/$/.test(a.imageSource??'')?'<figcaption>Illustrative stock photo · <a href="'+esc(a.imageSource)+'" rel="noopener noreferrer">Pexels</a></figcaption>':'<figcaption>UniCare editorial illustration</figcaption>';
 const figure=image?'<figure class="article-figure">'+img(image,a.imageAlt||'','width="960" height="540" fetchpriority="high"')+credit+'</figure>':'';
 return mast(a.category,a.title,a.summary)+section('<article class="panel article-reading">'+stamp+figure+String(a.body).split(/\n+/).filter(Boolean).map(line=>'<p>'+esc(line)+'</p>').join('')+'<div class="article-source">'+primary+'<p class="hint">General education only. For advice about your situation, speak to your care team.</p></div>'+link('Back to blog','blog','secondary')+'</article>');
}
const cmsFields={
 facility:[['name','Name'],['type','Type',['Hospital','Clinic','Laboratory']],['region','Governorate',regions],['district','District'],['specialty','Specialty',specs],['hours','Opening hours'],['fee','Base demo fee (EGP)','number'],['net','Plan IDs (comma-separated 0,1,2)'],['description','Description','long'],['prior','Requires preauthorization','check']],
 doctor:[['display','Public name'],['facility','Facility ID'],['specialty','Specialty',specs],['account','Linked doctor test account'],['bio','Biography','long']],
 insurer:[['name','Company name'],['plan','Plan name']],
 page:[['title','Page title'],['body','Content','long']],
 social:[['network','Platform',['Facebook','Instagram','LinkedIn','YouTube','X','TikTok']],['url','Official HTTPS profile URL']],
 article:[['title','Article title'],['category','Category'],['summary','Summary','long'],['body','Article body','long'],['source','Reference URL']]
};
const cmsGroups=[
 ['Workspace',[['dashboard','Dashboard','dashboard'],['claim','Reservations & claims','receipt'],['calendar','Doctor calendars','calendar']]],
 ['Care directory',[['facility','All care facilities','building'],['hospital','Hospitals','hospital'],['clinic','Clinics','clinic'],['lab','Labs','lab'],['reference-facility','Cairo reference directory','building'],['doctor','Doctors','doctor'],['insurer','Insurers','shield']]],
 ['Website',[['page','Website pages','page'],['article','Blog articles','book'],['crm-news','Dashboard news','article'],['social','Social links','share'],['contact','Sample contact requests','mail'],['site-tools','Website tools','website']]],
 ['Accounts & oversight',[['account','All user accounts','users'],['patient-accounts','Patient accounts','patient'],['doctor-accounts','Doctor accounts','doctor'],['manager','Facility managers','manager'],['audit','Audit log','audit']]]
];
const cmsKinds=cmsGroups.flatMap(([,items])=>items);
const cmsLabels=Object.fromEntries(cmsKinds.map(([id,label])=>[id,label]));
const facilityFilter={hospital:'Hospital',clinic:'Clinic',lab:'Laboratory'};
const accountFilter={'patient-accounts':'patient','doctor-accounts':'doctor',manager:'facility'};
const getRecordKind=id=>Object.hasOwn(facilityFilter,id)?'facility':Object.hasOwn(accountFilter,id)?'account':id;
const cmsNewsPhotos=[['A02','Printed pages'],['A04','Appointment calendar'],['A47','Writing in a notebook']];
function websiteTools(){
 return '<h1>Website tools</h1><div class="dash-feed">'+
 panel('Public website','<p>Review changes in the same view visitors see.</p><div class="actions">'+link('Home','home','secondary')+link('Care directory','directory','secondary')+link('Medical blog','blog','secondary')+link('Contact page','contact','secondary')+'</div>')+
 panel('Search visibility','<p>Check the public sitemap and crawler instructions.</p><div class="actions">'+link('XML sitemap','sitemap.xml','secondary')+link('Robots.txt','robots.txt','secondary')+'</div>')+'</div>';
}
function coverEditor(record){
 if(!record?.coverEnabled)return '';
 const upload=record.active?'<form id="cms-cover-publish" class="stack"><h3>Public cover image</h3><p class="hint">Only publish images cleared for public use. Do not include patients, medical documents, or private information.</p>'+field('PNG or JPEG, up to 128 KB','<input type="file" name="photo" accept=".png,.jpg,.jpeg" required>')+checkLine('publicApproved','I have permission to publish this image publicly',false)+'<button class="btn">Publish image</button></form>':'';
 return upload+(record.hasCover?'<form id="cms-cover-remove"><button class="secondary">Remove cover image</button></form>':'');
}
function editor(kind,b){
 if(kind==='crm-news'){
  const photo=b?.image?.match(/^\/blog-photos\/(A\d+)\.webp$/)?.[1]??'A02';
  const targets=[['facility','Care directory'],['claim','Reservations'],['article','Blog articles']];
  return '<form id="cms-save" class="stack"><h3>'+(b?'Edit news slide':'New news slide')+'</h3>'+
   field('Slide ID',inp('id',b?.id,'required maxlength="50"'+(b?' readonly':'')))+'<p class="hint">The dashboard shows the first eight active slides in Slide ID order.</p>'+
   field('Category label',inp('tag',b?.tag,'required maxlength="40"'))+
   field('Headline',inp('title',b?.title,'required maxlength="95"'))+
   field('News text','<textarea name="copy" required maxlength="350">'+esc(b?.copy)+'</textarea>')+
   field('Slide photo',sel('photo',cmsNewsPhotos.map(([id,name])=>opt(id,name,photo)).join('')))+
   field('Button label',inp('cta',b?.cta,'maxlength="45"'))+
   field('Button destination',sel('section',opt('','No button',b?.section)+targets.map(([id,name])=>opt(id,name,b?.section)).join('')))+
   checkLine('active','Show on dashboard',b?.active??true)+'<button class="btn">Save news slide</button></form>';
 }
 if(kind==='account'){
  if(!b)return '<p>Select a demo account to enable or disable it. Users create test accounts through registration.</p>';
  if(b.qaFixture)return '<p class="hint">Simulated, read-only profile. Sign-in is disabled.</p>'+(b.detail?profileCard(b.detail,true):'');
  const reviewOptions=b.role==='insurer'?opt('','No review access',b.reviewPlan??'')+
   (b.reviewPlan&&!db.insurers.some(p=>p.id===b.reviewPlan)?opt(b.reviewPlan,'Inactive plan (no access)',b.reviewPlan):'')+
   db.insurers.map(p=>opt(p.id,p.name+' · '+p.plan,b.reviewPlan)).join(''):'';
  const reviewer=b.role==='insurer'?'<form id="cms-reviewer-scope" class="stack"><h3>Demo insurance review access</h3><p>This assignment limits simulated prior approvals and claims to one demo plan. It does not connect to an insurer.</p><input type="hidden" name="account" value="'+esc(b.id)+'">'+field('Assigned demo insurance plan',sel('plan',reviewOptions))+'<button class="btn">Save review access</button></form>':'';
  return (b.detail?profileCard(b.detail,true):'')+'<form id="cms-save" class="stack"><h3>Manage '+esc(b.username)+'</h3><p>Role: '+esc(b.role)+'</p><input type="hidden" name="id" value="'+esc(b.id)+'">'+checkLine('active','Account is active',!!b.active)+'<button class="btn">Save account status</button></form>'+reviewer;
 }
 if(!cmsFields[kind])return '<p>This view is read-only.</p>';
 const fields=cmsFields[kind].map(([k,label,type])=>type==='check'?checkLine(k,label,b?.[k]):field(label, type==='long'?'<textarea name="'+k+'" maxlength="3500">'+esc(b?.[k])+'</textarea>':Array.isArray(type)?sel(k,listOpt(type,b?.[k]??(kind==='facility'&&k==='type'?facilityFilter[cmsKind]:''))):inp(k,b?.[k],type==='number'?'type="number" min="0" max="10000"':'maxlength="350"'))).join('');
 return '<form id="cms-save" class="stack"><h3>'+(b?'Edit '+esc(b.id):'Create a record')+'</h3>'+field('Record ID',inp('id',b?.id,'required maxlength="50"'+(b?' readonly':'')))+fields+checkLine('active','Publish / active',b?.active??true)+'<button class="btn">Save to database</button></form>'+coverEditor(b);
}
let cmsRows=[];
async function cms(){
 if(user?.role!=='admin')return signin('Admin CMS');
 const nav=cmsNavigation();
 if(cmsKind==='dashboard'){
  const data=await api('cms/dashboard').catch(()=>null);
  return cmsLayout(nav,dashboardMarkup(data,newestArticles(db.articles).slice(0,6),!data));
 }
 if(cmsKind==='site-tools')return cmsLayout(nav,websiteTools());
 if(cmsKind==='reference-facility'){
  const {rows}=await api('cms?kind=reference-facility');
  const table=crmTable('reference-facility',{label:'Cairo reference facilities',headers:['Facility','Type','District','Address','Public phone','Source','Source checked'],rows:rows.map(x=>{
   let source=null;try{const url=new URL(x.source_url);if(url.protocol==='https:')source=url;}catch{}
   return {id:x.id,cells:[x.name,x.type==='hospital'?'Hospital':'Clinic',x.area,x.address,x.public_phone||'—',source?.hostname||'—',x.source_checked_at],actions:source?'<a class="secondary" href="'+esc(source.href)+'" target="_blank" rel="noopener noreferrer">Official source</a>':''};
  })});
  return cmsLayout(nav,'<h1>Cairo reference directory</h1><section class="panel crm-records"><h3>Public facility listings ('+rows.length+')</h3><p>Reference only. These Cairo facilities are not bookable through UniCare and are separate from the demo care directory. UniCare affiliation, insurance coverage, and appointment availability have not been verified. Confirm details with the facility or its official source.</p>'+table+'</section>');
 }

 const current=cmsKind,kind=getRecordKind(current),special=['claim','calendar'].includes(current),manager=current==='manager';
 const {rows:items}=special?{rows:[]}:await api('cms?kind='+kind);
 const rows=facilityFilter[current]?items.filter(x=>x.type===facilityFilter[current]):accountFilter[current]?items.filter(x=>x.role===accountFilter[current]):items;
 cmsRows=rows;
 const title=x=>x.name||x.display||x.title||x.topic||x.event||x.id;
 const creatable=!!cmsFields[kind]||kind==='crm-news';
 const editable=creatable||kind==='account';
 const counts=[['Published facilities',db.facilities.length],['Listed doctors',db.doctors.length],['Published articles',db.articles.length]];
 const metrics=counts.map(([label,count])=>'<div><span>'+label+'</span><strong>'+count+'</strong></div>').join('');
 const state=x=>x.qaFixture?'Simulated · read-only':x.active?'Active':'Inactive';
 const unavailable='—';
 const columns={
  facility:[['Facility',title],['Type',x=>x.type],['Governorate',x=>x.region],['Specialty',x=>x.specialty],['Fee (EGP)',x=>x.fee],['Status',state]],
  doctor:[['Doctor',title],['Specialty',x=>x.specialty],['Facility',x=>db.facilities.find(f=>f.id===x.facility)?.name??(x.qaFixture?x.facility:undefined)],['Account',x=>x.account?'Linked':'Unlinked'],['Status',state]],
  account:[['Account',x=>x.display],['Role',x=>x.role],['Access',state],['Insurer',x=>x.company],['Plan',x=>x.plan],['Membership',x=>x.assignmentStatus]],
  insurer:[['Company',title],['Plan',x=>x.plan],['Listed network facilities',x=>db.facilities.filter(f=>f.net?.includes(Number(x.id))).length],['Status',state]],
  article:[['Title',title],['Category',x=>x.category],['Source',x=>{try{return new URL(x.source).hostname}catch{return ''}}],['Reviewed',x=>x.reviewedAt],['Status',state]],
  page:[['Page',title],['Route',x=>({home:'/',about:'/about',contact:'/contact'})[x.id]],['Content length',x=>String(x.body||'').length],['Status',state]],
  social:[['Platform',x=>x.network],['Profile URL',x=>x.url],['Status',state]],
  contact:[['Request',x=>x.topic],['Received',x=>x.created],['Status',x=>x.status]],
  audit:[['Event',x=>x.event],['Date',x=>x.created?.slice(0,10)],['Time (UTC)',x=>x.created?.slice(11,19)]],
  manager:[['Manager',x=>x.display],['Alias',x=>x.username],['Access',state]],
  'crm-news':[['Headline',title],['Category',x=>x.tag],['Photo',x=>cmsNewsPhotos.find(([id])=>x.image==='/blog-photos/'+id+'.webp')?.[1]],['Destination',x=>cmsLabels[x.section]],['Status',state]]
 }[manager?current:kind]||[];
 const archive=['facility','doctor','article','social'].includes(kind)?kind:null;
 const records=!special?crmTable(current,{label:cmsLabels[current],headers:columns.map(([name])=>name),archive,rows:rows.map((x,i)=>({
   id:x.id||'row-'+i,cells:columns.map(([,read])=>read(x)??unavailable),archivable:!!x.active,
   actions:editable&&x.role!=='admin'&&(!x.qaFixture||kind==='account')?button(x.qaFixture?'View profile':'Edit','cms-edit','data-id="'+esc(x.id)+'"','secondary'):''
 }))}):'';
 return cmsLayout(nav,'<h1>'+esc(cmsLabels[current])+'</h1><div class="cms-metrics">'+metrics+'</div>'+(special?(current==='claim'?await reservationsPanel():await calendarPanel(db.doctors)):'<section class="panel crm-records"><div class="head-row"><h3>Records ('+rows.length+')</h3>'+(creatable?button(kind==='crm-news'?'New slide':'New record','cms-new','','secondary'):manager?button('New manager','cms-manager-new','','secondary'):'')+'</div>'+records+'</section>'));
}
function cmsNavigation(){
 const menu=cmsGroups.map(([group,items])=>'<div class="crm-nav-group"><p class="crm-nav-label">'+esc(group)+'</p>'+items.map(([id,label,icon])=>
  '<button type="button" class="cms-section crm-nav-link" data-action="cms-kind" data-id="'+id+'"'+(id===cmsKind?' aria-current="page"':'')+' title="'+esc(label)+'">'+crmIcon(icon)+'<span>'+esc(label)+'</span></button>').join('')+'</div>').join('');
 return '<nav class="crm-flat-nav" aria-label="CMS sections">'+menu+'</nav>';
}
const crmIcon=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+({
 menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
 search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
 website:'<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c4 4.5 4 12.5 0 17M12 3.5c-4 4.5-4 12.5 0 17"/>',
 logout:'<path d="M11 20H5V4h6m-1 8h10m-4-4 4 4-4 4"/>',
 news:'<path d="M18 8a6 6 0 0 0-12 0c0 5-2 5-2 8h16c0-3-2-3-2-8m-8 11a2 2 0 0 0 4 0"/>',
 chevron:'<path d="m7 10 5 5 5-5"/>',
 dashboard:'<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
 receipt:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6"/>',
 calendar:'<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 10h16m-11 5h2m3 0h2"/>',
 building:'<path d="M4 20h16m-14 0V8l12-4v16M9 11h1m3 0h1m-5 4h1m3 0h1"/>',
 hospital:'<path d="M4 20h16M6 20V6h12v14m-6-11v6m-3-3h6"/>',
 clinic:'<path d="M4 11h16M6 11v9h12v-9M3 11l2-6h14l2 6m-9 2v4m-2-2h4"/>',
 lab:'<path d="M9 4h6m-5 0v6l-5 8a1.5 1.5 0 0 0 1 2h12a1.5 1.5 0 0 0 1-2l-5-8V4M8 14h8"/>',
 doctor:'<path d="M5 4v6a4 4 0 0 0 8 0V4m-8 0h2m4 0h2m-4 10v2a3 3 0 0 0 6 0v-2"/><circle cx="17" cy="12" r="2"/>',
 shield:'<path d="M12 3 5 6v5c0 4.3 3 7.5 7 10 4-2.5 7-5.7 7-10V6l-7-3Zm-3 9 2 2 4-4"/>',
 page:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
 book:'<path d="M12 6c-3-2-6-2-8-1v13c2-1 5-1 8 1 3-2 6-2 8-1V5c-2-1-5-1-8 1Zm0 0v13"/>',
 article:'<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 9h3v4H8zm6 0h3m-3 4h3M8 16h9"/>',
 share:'<circle cx="6" cy="12" r="2"/><circle cx="17" cy="6" r="2"/><circle cx="17" cy="18" r="2"/><path d="m8 11 7-4m-7 6 7 4"/>',
 mail:'<rect x="4" y="6" width="16" height="12" rx="2"/><path d="m5 8 7 5 7-5"/>',
 users:'<circle cx="10" cy="8" r="3"/><path d="M4 19v-2a6 6 0 0 1 12 0v2m0-14a3 3 0 0 1 0 6m2 3a4 4 0 0 1 3 4v1"/>',
 patient:'<circle cx="10" cy="8" r="3"/><path d="M4 19v-2a6 6 0 0 1 12 0v2m3-12v6m-3-3h6"/>',
 manager:'<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V5h6v3m-11 5h16m-9 0v3h2v-3"/>',
 audit:'<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2m-6 6h6m-6 4h6"/>'
}[name]||'')+'</svg>';
let cmsCollapsed=false;
const cmsSearchResults=q=>{
 const s=String(q??'').trim().toLowerCase();
 return cmsKinds.filter(row=>!s||row[1].toLowerCase().includes(s));
};
function cmsSearch(q=''){
 const suggestions=cmsSearchResults(q);
 return '<div class="crm-quick-search"><label for="crm-section-query">Search CRM sections</label><input id="crm-section-query" type="search" value="'+esc(q)+'" placeholder="Try doctors or blog" maxlength="60"><div class="crm-search-matches" aria-live="polite">'+cmsSearchSuggestions(suggestions)+'</div></div>';
}
function cmsSearchSuggestions(matches){
 return matches.length?matches.map(([id,label])=>button(label,'cms-kind','data-id="'+id+'"','cms-section')).join(''):msg('No matching sections.');
}
function cmsLayout(nav,content){
 const name=String(user?.display||'Administrator');
 const navigationAria=matchMedia('(max-width: 740px)').matches?' aria-haspopup="dialog"':' aria-expanded="'+(!cmsCollapsed)+'" aria-controls="crm-side"';
 const initials=(name.trim().split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]).join('')||'A').toUpperCase();
 return '<div class="cms-shell'+(cmsCollapsed?' cms-shell-compact':'')+'"><header class="cms-top">'+
 '<a href="/cms" class="crm-top-brand" aria-label="UniCare admin dashboard"><img class="cms-logo" src="/logo-ink-en.png" alt="UniCare"></a>'+
 '<button type="button" class="crm-top-button crm-nav-trigger" data-action="cms-menu" aria-label="Toggle CRM sections"'+navigationAria+'>'+crmIcon('menu')+'</button>'+
 '<form id="cms-quick-search" class="crm-top-search" role="search"><input name="query" type="search" aria-label="Find a CRM section" placeholder="Search sections…" maxlength="60"><button type="submit" aria-label="Search sections">'+crmIcon('search')+'</button></form>'+
 '<div class="crm-top-tools"><button type="button" class="crm-top-button crm-mobile-search" data-action="cms-search" aria-label="Search sections">'+crmIcon('search')+'</button>'+
 '<a href="/" class="crm-top-button crm-site-link" title="View website" aria-label="View website">'+crmIcon('website')+'</a>'+
 '<button type="button" class="theme-switch crm-top-button" data-theme-toggle aria-label="Switch color theme" hidden></button>'+
 '<button type="button" class="crm-top-button" data-action="cms-news" aria-label="UniCare news" title="UniCare news">'+crmIcon('news')+'</button>'+
 '<details class="crm-account"><summary aria-label="Account options"><span class="crm-avatar" aria-hidden="true">'+esc(initials)+'</span><span class="crm-account-label"><b>'+esc(name)+'</b><small>Administrator</small></span>'+crmIcon('chevron')+'</summary><div class="crm-account-menu"><a href="/profile">My profile</a><a href="/" class="crm-site-alt">View website</a>'+button('Sign out','logout','','crm-account-signout')+'</div></details><button type="button" class="crm-top-button" data-action="logout" aria-label="Sign out of UniCare" title="Sign out">'+crmIcon('logout')+'</button></div></header>'+
 '<aside class="cms-side" id="crm-side">'+nav+'</aside><div class="cms-work">'+content+'</div></div>';
}

async function render(keepPublicFallback=false){
 const [r,id]=route(),t=++token,sidebarScroll=main.querySelector('.cms-side .crm-flat-nav')?.scrollTop??0;navRender(r);
 const views={home,about,contact,insurance,hospitals:()=>directory('hospitals'),clinics:()=>directory('clinics'),directory:()=>directory('directory'),facility:()=>facility(id),doctor:()=>doctor(id),blog,article:()=>article(id),login,'reset-password':resetPassword,register,profile,health,bookings:bookingsPage,cms};
 try{const w=await (views[r]??home)();if(t===token){disposeDropzonePickers(main);main.innerHTML=w;localize(main);if(r==='cms'){initCrm(main);mountDashboard(main);const sidebar=main.querySelector('.cms-side .crm-flat-nav');if(sidebar){sidebar.scrollTop=sidebarScroll;const item=sidebar.querySelector('[aria-current=page]');if(item&&sidebar.clientHeight){const top=sidebar.getBoundingClientRect(),entry=item.getBoundingClientRect();sidebar.scrollTop+=entry.bottom>top.bottom?entry.bottom-top.bottom:entry.top<top.top?entry.top-top.top:0;}}}if(r==='home')animateInsights();if(r==='profile'){mountAccountProfile(main);mountProfileFiles(main,api,uiLocale);mountDropzonePicker(main.querySelector('#profile-avatar-upload input[type=file]'),{locale:uiLocale,count:1,maxBytes:131072});}if(r==='contact')setupEnquiry(main.querySelector('#general-contact'));document.dispatchEvent(new Event('unicare:render'));}}
 catch(e){if(t===token&&!keepPublicFallback){main.innerHTML=mast('UniCare','Could not open this page',e.message)+section(link('Back to home','home'));localize(main);}}
}
function navigate(r){if(modal.open)modal.close();const to=pagePath(r);if(location.pathname+location.search===to)render();else location.assign(to);}
function quoteResult(q,d){d.innerHTML=quoteMarkup(q);}
async function reviewQuote(){
 const f=$('reserve'),v=f.elements.plan.value,plan=await api('reservation-quote',{slot:booking.slot,plan:v,member:f.elements.member.value});
 $('booking-quote').innerHTML=badge(plan.status)+priceDetails(plan.receipt)+'<p>'+esc(plan.approval)+' · Consultation only. Tests, medicines and procedures excluded. No real coverage.</p>';booking.version=plan.version;
 $('booking-final').innerHTML=(plan.status==='Out of network'?checkLine('acceptExtra','I accept the '+money(plan.extra)+' additional out-of-network fee and the displayed total.'):'')+'<button type="submit" class="btn">Confirm demo reservation</button>';
 booking.plan=v;
}
document.addEventListener('submit',async e=>{
 const f=e.target,formId=f.getAttribute("id");if(!formId)return;e.preventDefault();
 const btn=f.querySelector('button[type=submit],button:not([type])');if(btn)btn.disabled=true;
 const x=Object.fromEntries(new FormData(f));
 try{
  if(formId==='recovery-reset-start'){
   const result=await api('password-recovery',{action:'reset-start',alias:x.alias,email:x.email});
   resetFlow={challenge:result.challenge,message:result.message,complete:false};await render();main.querySelector('#recovery-reset-finish input')?.focus();return;
  }
  if(formId==='recovery-reset-finish'){
   if(x.password!==x.confirmPassword)throw Error('Enter the same new password in both fields.');
   await api('password-recovery',{action:'reset-confirm',challenge:resetFlow.challenge,code:x.code,password:x.password});
   user=null;resetFlow={challenge:'',message:'',complete:true};await render();return;
  }
  if(formId==='recovery-enroll-start'){
   const result=await api('password-recovery',{action:'enroll-start',email:x.email,password:x.password});enrollmentChallenge=result.challenge;showEnrollment(true,result.message);return;
  }
  if(formId==='recovery-enroll-finish'){
   await api('password-recovery',{action:'enroll-confirm',challenge:enrollmentChallenge,code:x.code});enrollmentChallenge='';modal.close();await render();notify('Recovery email verified.');return;
  }
  if(formId==='profile-avatar-upload'||formId==='profile-avatar-remove'){
   const remove=formId==='profile-avatar-remove',file=x.photo;
   if(!remove&&(!(file instanceof File)||!file.size||file.size>131072))throw Error(uiLocale==='ar'?'اختر صورة بحجم لا يزيد عن 128 كيلوبايت.':'Choose an image up to 128 KB.');
   const extension=remove?'':/\.(png|jpe?g)$/i.exec(file.name)?.[1];
   if(!remove&&!extension)throw Error('Choose a PNG or JPEG photo.');
   const response=await fetch('/api/profile-avatar',{method:'POST',body:remove?undefined:file,headers:remove?{'x-uc-avatar-action':'remove'}:{'x-uc-avatar-name':'photo.'+extension},cache:'no-store'});
   if(!response.ok)throw Error((await response.json()).error||'Photo could not be saved.');
   await render();return;
  }
  if(formId==='cms-cover-publish'||formId==='cms-cover-remove'){
   const remove=formId==='cms-cover-remove',file=x.photo,target=cmsEditor,kind=cmsEditorKind;
   if(!target?.coverEnabled||!['article','facility'].includes(kind))throw Error('Select an eligible record.');
   if(!remove&&x.publicApproved!=='on')throw Error('Confirm permission to use this image publicly.');
   if(!remove&&(!(file instanceof File)||!file.size||file.size>131072))throw Error('Choose an image up to 128 KB.');
   const extension=remove?'':/\.(png|jpe?g)$/i.exec(file.name)?.[1];
   if(!remove&&!extension)throw Error('Choose a PNG or JPEG photo.');
   const response=await fetch('/api/cms-cover?kind='+kind+'&id='+encodeURIComponent(target.id),{method:'POST',body:remove?undefined:file,headers:remove?{'x-uc-cover-action':'remove'}:{'x-uc-cover-action':'publish','x-uc-cover-name':'photo.'+extension},cache:'no-store'});
   if(!response.ok)throw Error((await response.json()).error||'Cover image could not be saved.');
   modal.close();await reload();await render();notify(remove?'Cover image removed.':'Cover image published.');return;
  }
  if(formId==='cms-quick-search'){open('Go to a section',cmsSearch(x.query));modal.querySelector('input')?.focus();return;}
  if(formId==='calendar-week'){calendarDoctor=x.doctor;weekStart=x.day;return render();}
  if(formId==='calendar-update'){await api('calendar',{doctor:calendarDoctor,dates:new FormData(f).getAll('days'),time:x.time,action:x.action});await render();notify('Calendar refreshed. Booked slots were preserved.');return;}
  if(formId==='facility-settings'){await api('facility-settings',{outFee:Number(x.fee),net:db.insurers.filter(i=>x['network-'+i.id]==='on').map(i=>Number(i.id))});await render();notify('Facility settings saved.');return;}
  if(formId==='manager-setup'){const result=await api('manager-setup',x);f.reset();if(cmsKind==='manager')await render();open('Organization account created','<p>Store this one-time demo password privately.</p><code>'+esc(result.password)+'</code>');return;}
  if(formId==='booking-filter'){bookingFilters=x;return render();}
  if(formId==='confirm-booking-action'){await api('booking-action',x);modal.close();await render();notify('Reservation updated.');return;}
  if(formId==='home-search'){navigate('directory?q='+encodeURIComponent(x.q.trim()));return;}
  if(formId==='directory-filter'){search={...x,q:x.q.trim()};return await render();}
  if(formId==='blog-filter'){blogSearch=x;return await render();}
  if(['login','register'].includes(formId)){user=(await api(formId,formId==='login'?{...x,remember:x.remember==='on'}:x)).user;navigate(user.role==='admin'?'cms':'profile');return;}
  if(formId==='insurance-quote'){quoteResult(await api('quote',x),$('quote-result'));return;}
  if(formId==='lookup'){const p=await api('lookup',x);$('lookup-result').innerHTML='<div class="notice-box"><strong>'+esc(p.name)+'</strong><p>'+esc(p.reference)+' · '+esc(p.company||'No company assigned')+' · '+esc(p.plan)+' · '+esc(p.status)+'</p><p>'+esc(p.note)+'</p></div>';return;}
  if(formId==='reserve'){if(x.plan!==booking?.plan)throw Error('Review the current coverage and price first.');const c=await api('reserve',{slot:booking.slot,key:booking.key,version:booking.version,member:x.member,plan:x.plan,acceptExtra:x.acceptExtra==='on'});notify('Demo appointment saved. Estimated total: '+money(c.patient));navigate('bookings');return;}
  if(formId==='upload'){const g=new FormData(f);await api('upload',g);notify('Sample document saved to your demo profile.');return await render();}
  if(formId==='slot'){await api('slot',x);notify('Availability saved.');return await render();}
  if(formId==='contact'){const c=await api('contact',x);$('contact-result').innerHTML=msg('Sample enquiry saved: '+c.reference);return;}
  if(formId==='private-profile'){
   const admin=user.role==='admin',path='profile-detail'+(admin?'?account='+encodeURIComponent(cmsEditor.id):'');
   const changed=Object.fromEntries(Object.entries(x).filter(([k,v])=>v!==Array.from(f.elements[k].options).find(o=>o.defaultSelected)?.value));
   await api(path,changed);if(admin){const updated={...cmsEditor,detail:await api(path)};openCrmEditor('account',updated);modal.querySelector('.crm-dialog-notice').textContent='Profile details saved.';}else{await render();notify('Profile details saved.');}return;
  }
  if(formId==='cms-bulk-confirm'){
    if(!archivePending)throw Error('Select records again.');
    const {kind,ids,clear}=archivePending;
    const result=await api('cms/bulk',{kind,action:'archive',ids});archivePending=null;clear();
    modal.close();await reload();notify(result.archived+' '+(result.archived===1?'record':'records')+' archived.');return await render();
  }
  if(formId==='crm-calendar-slot'){
    await api('calendar',{doctor:x.doctor,dates:[x.date],time:x.time,action:x.action});
    modal.close();await render();notify('Calendar slot updated.');return;
  }
  if(formId==='cms-reviewer-scope'){
    await api('cms/insurance-reviewer',{account:x.account,plan:x.plan||null});
    cmsEditor=cmsEditorKind=null;modal.close();notify('Demo insurance review access saved.');return await render();
  }
  if(formId==='cms-save'){
    const fields={...x,prior:x.prior==='on'};delete fields.id;delete fields.active;
    await api('cms',{kind:cmsEditorKind,id:x.id,active:x.active==='on',fields});
    cmsEditor=cmsEditorKind=null;modal.close();await reload();notify('Saved to the database.');return await render();
  }
 }catch(e){
  if(formId.startsWith('recovery-')){const error=f.querySelector('#recovery-error');if(error)error.textContent=e.message;return;}
  const area=formId==='lookup'?$('lookup-result'):formId==='insurance-quote'?$('quote-result'):null;
  const inline=f.closest('.crm-dialog')?.querySelector('.crm-dialog-notice');
  if(area)area.innerHTML=msg(e.message);else if(inline)inline.textContent=e.message;else notify(e.message);
 }finally{if(btn)btn.disabled=false;}
});
document.addEventListener('input',e=>{if(e.target.id==='crm-section-query')modal.querySelector('.crm-search-matches').innerHTML=cmsSearchSuggestions(cmsSearchResults(e.target.value));});
document.addEventListener('keydown',e=>{const menu=main.querySelector('.crm-account[open]');if(e.key==='Escape'&&menu){menu.open=false;menu.querySelector('summary')?.focus();}if(e.key==='Enter'&&e.target.id==='crm-section-query'){e.preventDefault();modal.querySelector('.crm-search-matches button')?.click();}});
document.addEventListener('click',e=>{const menu=main.querySelector('.crm-account[open]');if(menu&&!menu.contains(e.target))menu.open=false;});
document.addEventListener('change',e=>{if(e.target.form?.id==='reserve'&&['plan','member'].includes(e.target.name)){booking.plan=null;$('booking-final').replaceChildren();$('booking-quote').replaceChildren();}});
document.addEventListener('click',async e=>{
 const el=e.target.closest('[data-action]');if(!el)return;
 const a=el.dataset.action,id=el.dataset.id;
 try{
  if(a==='menu'){const vis=$('nav').classList.toggle('is-open');el.setAttribute('aria-expanded',vis);return;}
  if(a==='close'){modal.close();return;}
  if(a==='clear'){search={};return render();}
  if(a==='choose-slot'){slotDialog(id,el.dataset.doctor,el.dataset.day,el.textContent);return;}
  if(a==='quote-booking'){await reviewQuote();return;}
  if(a==='logout'){el.disabled=true;try{await api('logout',{});}finally{el.disabled=false;}user=null;cmsEditor=cmsEditorKind=archivePending=null;resetCrmTables();navigate('home');return;}
  if(a==='consent'){await api('consent',{allow:el.dataset.allow==='true'});notify('Sample consent updated.');return render();}
  if(a==='view-doc'){const d=await api('document?id='+encodeURIComponent(id));open(d.name,'<p>'+esc(d.content).replaceAll('\n','<br>')+'</p>');return;}
  if(a==='receipt'||a==='calendar-detail'){
   const rows=a==='calendar-detail'?(await api('bookings')).bookings:reservationRows;
   const b=rows.find(r=>r.id===id);if(!b)throw Error('Refresh the calendar.');open('Reservation receipt',receiptDetail(b));return;
  }
  if(a==='manage-booking'){
   const b=reservationRows.find(r=>r.id===id),action=el.dataset.step;
   const slots=action==='reschedule'?(await api('availability?doctor='+encodeURIComponent(b.doctor))).slots:[];
   open(actionNames[action],'<p>'+esc(b.facilityName)+' · '+esc(b.date)+' · '+esc(b.time)+'</p><form class="stack" id="confirm-booking-action"><input type="hidden" name="id" value="'+esc(id)+'"><input type="hidden" name="action" value="'+esc(action)+'">'+(action==='reschedule'?field('New appointment (Africa/Cairo)',sel('slot',slots.map(s=>opt(s.id,s.date+' · '+s.time)).join(''))):'')+'<button class="btn">Confirm action</button></form>');return;
  }
  if(a==='booking-action'){await api('booking-action',{id,action:el.dataset.step});notify('Reservation status updated.');return render();}
  if(a==='health-action'){
   const action=el.dataset.kind,d=await api('health',{action,id,allow:el.dataset.allow==='true'});
   if(action==='share'){notify('Sample record access updated.');return render();}
   const title=action==='answer'?'Sample assistant result':action==='extract'?'Sample document extraction':d.name;
   const chart=d.values?'<svg class="lab-chart" viewBox="0 0 300 100" role="img" aria-label="Fictional lab result comparison: 13.1 to 13.6 grams per decilitre"><path d="M35 75H285M65 63L230 28" fill="none" stroke="#176c98" stroke-width="3"/><circle cx="65" cy="63" r="5" fill="#176c98"/><circle cx="230" cy="28" r="5" fill="#176c98"/><text x="48" y="48">13.1</text><text x="211" y="15">13.6</text></svg>':'';
   open(title,'<p>'+esc(d.answer||d.summary||d.content).replaceAll('\n','<br>')+'</p>'+chart+(d.method?msg(d.method):'')+(d.page?'<p class="hint">Source: '+esc(d.name)+' · page '+d.page+'</p>':''));
   return;
  }
  if(a==='recovery-enroll'){enrollmentChallenge='';showEnrollment();return;}
  if(a==='recovery-restart'){resetFlow={challenge:'',message:'',complete:false};await render();return;}
  if(a==='cms-menu'){
   if(matchMedia('(max-width: 740px)').matches){open('CMS sections',main.querySelector('.cms-side').innerHTML);return;}
   const shell=main.querySelector('.cms-shell');cmsCollapsed=shell.classList.toggle('cms-shell-compact');el.setAttribute('aria-expanded',String(!cmsCollapsed));return;
  }
  if(a==='cms-search'){open('Go to a section',cmsSearch());modal.querySelector('input')?.focus();return;}
  if(a==='cms-news'){if(cmsKind!=='dashboard'){cmsKind='dashboard';await render();}const news=main.querySelector('#dash-news');news?.setAttribute('tabindex','-1');news?.focus();news?.scrollIntoView({block:'center'});return;}
  if(a==='cms-refresh'){el.disabled=true;await reload().catch(()=>{});await render();main.querySelector('[data-action=cms-refresh]')?.focus({preventScroll:true});return;}
  if(a==='cms-kind'){if(!Object.hasOwn(cmsLabels,id))return;if(modal.open)modal.close();cmsKind=id;cmsEditor=null;return render().then(()=>{const destination=main.querySelector('.cms-work h1');destination?.setAttribute('tabindex','-1');destination?.focus();});}
  if(a==='cms-new'){const kind=getRecordKind(cmsKind);if(cmsFields[kind]||kind==='crm-news')openCrmEditor(kind,null);return;}
  if(a==='cms-manager-new'){open('New facility manager',organizationSetup(),true);return;}
  if(a==='cms-edit'){
   const current=cmsKind,kind=getRecordKind(current);
   let record=cmsRows.find(x=>x.id===id);if(!record||record.role==='admin')return;
   if(kind==='account'&&['patient','doctor'].includes(record.role))record={...record,detail:await api('profile-detail?account='+encodeURIComponent(record.id))};
   if(cmsKind===current)openCrmEditor(kind,record);return;
  }
  if(a==='crm-booking'){
   const b=reservationRows.find(r=>r.id===id);if(!b)throw Error('Refresh reservations and try again.');
   open('Reservation details',receiptDetail(b)+'<div class="actions">'+b.actions.map(k=>button(actionNames[k],'manage-booking','data-id="'+esc(b.id)+'" data-step="'+k+'"','secondary')).join('')+'</div>',true);return;
  }
  if(a==='cms-edit-slot'){
   const {date,time,doctor,state}=el.dataset;
   open('Edit calendar slot','<p>'+esc(date)+' · '+esc(time)+' (Africa/Cairo)</p><form id="crm-calendar-slot" class="stack">'+
    ['date','time','doctor'].map(k=>'<input type="hidden" name="'+k+'" value="'+esc(el.dataset[k])+'">').join('')+
    field('Availability',sel('action',opt('open','Available',state==='Blocked'?'block':'open')+opt('block','Blocked',state==='Blocked'?'block':'open')))+'<button class="btn">Save availability</button></form>',true);return;
  }
 }catch(e){notify(e.message);}
});
addEventListener('hashchange',()=>{if(modal.open)modal.close();render().then(()=>{window.scrollTo(0,0);main.focus({preventScroll:true});});});
(async()=>{
 // Public reading pages retain their server-rendered content when data or
 // session requests are unavailable. Private routes keep their existing gates.
 const publicFallback=main.hasAttribute('data-public-fallback')&&['','#content'].includes(location.hash);
 const refreshSession=api('session').then(x=>{user=x.user});
 if(publicFallback){
  try{await Promise.all([reload(),refreshSession.catch(()=>{})]);}
  catch{navRender(route()[0]);return;}
  return render(true);
 }
 try{await Promise.all([reload(),refreshSession]);await render()}
 catch(e){main.innerHTML=mast('UniCare','Demo temporarily unavailable',e.message)+section('<p>Reload the page to retry the database connection.</p>');}
})();
