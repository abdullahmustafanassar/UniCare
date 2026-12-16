const pfCopy={
 en:{title:'Private document upload',fixture:'Upload test PDFs only. Files expire after 24 hours. Do not upload medical records or identity documents.',template:'Download a test PDF',pick:'1. Choose up to five test PDFs',visit:'Attended visit reference (leave blank to upload to your own profile)',next:'Continue',review:'2. Categorize and review files',back:'Back',save:'Upload batch',category:'Category for',categories:['Visit report','Lab report','Identity document','Credential','Other document'],saved:'Test files saved.',error:'The batch could not be saved. Check the files and your upload permission.',limit:'Choose one to five test PDFs no larger than 2 KB each.',mine:'Your files',empty:'No test files uploaded.',refresh:'Refresh files',perm:'Care-team upload permission',permHint:'Choose who may upload reports for an attended visit. This does not give them access to download your files.',visitRequired:'Attended visit reference',doctor:'Doctor',facility:'Hospital or clinic',grant:'Allow uploads',revoke:'Revoke permission',permissionSaved:'Upload permission updated.',remove:'Delete test file',confirm:'Permanently delete this test file?',removed:'Test file deleted.',pending:'File hidden. Storage cleanup is pending.',retry:'Retry file cleanup',removeError:'The file could not be deleted. Try again.'},
 ar:{title:'رفع المستندات الخاصة',fixture:'ارفع ملفات PDF التجريبية فقط. تنتهي صلاحية الملفات بعد ٢٤ ساعة. لا ترفع تقارير طبية أو مستندات هوية.',template:'تنزيل ملف PDF تجريبي',pick:'١. اختر ما يصل إلى خمسة ملفات تجريبية',visit:'مرجع الزيارة المكتملة (اتركه فارغًا للرفع إلى ملفك)',next:'متابعة',review:'٢. تصنيف الملفات ومراجعتها',back:'رجوع',save:'رفع الملفات',category:'تصنيف ملف',categories:['تقرير زيارة','نتيجة مختبر','مستند هوية','مستند مهني','مستند آخر'],saved:'تم حفظ الملفات التجريبية.',error:'تعذّر حفظ الملفات. تحقّق من الملفات وإذن الرفع.',limit:'اختر من ملف واحد إلى خمسة ملفات تجريبية، بحد أقصى ٢ كيلوبايت لكل ملف.',mine:'ملفاتك',empty:'لم تُرفع ملفات تجريبية بعد.',refresh:'تحديث الملفات',perm:'إذن الرفع لفريق الرعاية',permHint:'اختر من يمكنه رفع تقارير زيارة مكتملة. لا يمنحه هذا الإذن حق تنزيل ملفاتك.',visitRequired:'مرجع الزيارة المكتملة',doctor:'الطبيب',facility:'المستشفى أو العيادة',grant:'السماح بالرفع',revoke:'إلغاء الإذن',permissionSaved:'تم تحديث إذن الرفع.',remove:'حذف الملف التجريبي',confirm:'هل تريد حذف هذا الملف التجريبي نهائيًا؟',removed:'تم حذف الملف التجريبي.',pending:'تم إخفاء الملف. لا تزال إزالته من التخزين معلقة.',retry:'إعادة محاولة إزالة الملف',removeError:'تعذّر حذف الملف. حاول مرة أخرى.'}
};
const mimeCopy={
 en:{note:'Preview: choose PDF, PNG, JPG or JPEG test files only. Files expire after 24 hours. Do not upload medical or identity records.',pick:'1. Choose up to five test files',limit:'Choose PDF, PNG, JPG or JPEG test files up to 2 MB each.',partial:'Some files were saved. Check the remaining files and try again.'},
 ar:{note:'معاينة: اختر ملفات تجريبية بصيغة PDF أو PNG أو JPG أو JPEG فقط. تنتهي صلاحيتها بعد ٢٤ ساعة. لا ترفع تقارير طبية أو مستندات هوية.',pick:'١. اختر ما يصل إلى خمسة ملفات تجريبية',limit:'اختر ملفات PDF أو PNG أو JPG أو JPEG بحجم لا يتجاوز ٢ ميغابايت لكل ملف.',partial:'تم حفظ بعض الملفات. تحقّق من الملفات المتبقية وحاول مرة أخرى.'}
};
async function pfEncode(file){
 const bytes=new Uint8Array(await file.arrayBuffer());
 let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(binary);
}
const pfCategories=['report','lab','identity','credential','other'];
export function profileFilesMarkup(role,locale){
 const t=pfCopy[locale]??pfCopy.en;
 const care=['doctor','facility'].includes(role);
 return '<article class="panel" data-profile-files data-role="'+(care?'care':role==='patient'?'patient':'self')+'"><h2>'+t.title+'</h2><p data-pf-intro>'+t.fixture+'</p>'+
 '<p><a href="/api/profile-files/template" download>'+t.template+'</a></p>'+
 '<form data-pf-form class="stack"><fieldset data-pf-step="1"><legend>'+t.pick+'</legend><input type="file" accept=".pdf,application/pdf" multiple required aria-label="'+t.pick+'">'+
 (care?'<label class="field"><span>'+t.visit+'</span><input name="visit" autocomplete="off" maxlength="64" list="pf-visits"></label>':'')+
 '<button class="btn" type="button" data-pf-next>'+t.next+'</button></fieldset>'+
 '<fieldset data-pf-step="2" hidden><legend tabindex="-1">'+t.review+'</legend><div data-pf-review class="stack"></div>'+
 '<div class="actions"><button type="button" class="secondary" data-pf-back>'+t.back+'</button><button type="submit" class="btn">'+t.save+'</button></div></fieldset></form>'+
 (role==='patient'?'<form data-pf-grant class="stack"><h3>'+t.perm+'</h3><p>'+t.permHint+'</p><label class="field"><span>'+t.visitRequired+'</span><input required name="visit" maxlength="64" autocomplete="off" list="pf-visits"></label>'+
 '<label class="field"><span>'+t.perm+'</span><select name="role"><option value="doctor">'+t.doctor+'</option><option value="facility">'+t.facility+'</option></select></label><div class="actions"><button type="submit" class="secondary" value="grant">'+t.grant+'</button><button type="submit" class="secondary" value="revoke">'+t.revoke+'</button></div></form>':'')+
 '<datalist id="pf-visits"></datalist><p role="status" aria-live="polite" data-pf-status></p><h3>'+t.mine+'</h3><button type="button" class="secondary" data-pf-refresh>'+t.refresh+'</button><ul data-pf-files></ul></article>';
}
export function mountProfileFiles(root,api,locale){
 const el=root.querySelector('[data-profile-files]');if(!el)return;
 const t=pfCopy[locale]??pfCopy.en;
 const form=el.querySelector('[data-pf-form]'),file=form.querySelector('[type=file]'),steps=[...form.querySelectorAll('fieldset')],review=form.querySelector('[data-pf-review]'),status=el.querySelector('[data-pf-status]'),list=el.querySelector('[data-pf-files]');
 let picked=[],mimePreview=false;
 const typed=mimeCopy[locale]??mimeCopy.en;
 const say=text=>{status.textContent=text;};
 const visit=()=>form.elements.visit?.value.trim()||'';
 const step=n=>{steps.forEach((field,i)=>{field.hidden=i!==n;field.disabled=i!==n;});(n===1?steps[1].querySelector('legend'):file).focus();};
 async function refresh(){
  const {items,visits,pendingDeletes=[],mimePreview:typedEnabled}=await api('profile-files');list.replaceChildren();
  mimePreview=typedEnabled===true;
  file.accept=mimePreview?'.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg':'.pdf,application/pdf';
  file.setAttribute('aria-label',mimePreview?typed.pick:t.pick);
  steps[0].querySelector('legend').textContent=mimePreview?typed.pick:t.pick;
  el.querySelector('[data-pf-intro]').textContent=mimePreview?typed.note:t.fixture;
  const suggested=el.querySelector('#pf-visits');suggested.replaceChildren();
  for(const id of visits){const opt=document.createElement('option');opt.value=id;suggested.append(opt);}
  if(!items.length){const row=document.createElement('li');row.textContent=t.empty;list.append(row);}
  const removeButton=(id,retry)=>{
   const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=retry?t.retry:t.remove;
   button.addEventListener('click',async()=>{
    if(!retry&&!globalThis.confirm(t.confirm))return;
    button.disabled=true;
    try{const result=await api('profile-files/delete',{id});say(result.pending?t.pending:t.removed);await refresh();el.querySelector('[data-pf-refresh]').focus();}
    catch{button.disabled=false;say(t.removeError);}
   });
   return button;
  };
  for(const id of pendingDeletes){const li=document.createElement('li');li.append(removeButton(id,true));list.append(li);}
  for(const item of items){
   const li=document.createElement('li'),link=document.createElement('a');
   link.href='/api/profile-files/download?id='+encodeURIComponent(item.id);
   link.textContent=item.name;li.append(link,document.createTextNode(' · '+(t.categories[pfCategories.indexOf(item.category)]??t.categories.at(-1))+' '),removeButton(item.id,false));list.append(li);
  }
 }
 const load=()=>refresh().catch(()=>say(t.error));
 el.querySelector('[data-pf-refresh]').addEventListener('click',load);
 form.querySelector('[data-pf-next]').addEventListener('click',()=>{
  picked=[...file.files];
  const suffix=mimePreview?/\.(pdf|png|jpg|jpeg)$/i:/\.pdf$/i;
  if(!picked.length||picked.length>5||picked.some(f=>!f.size||f.size>(mimePreview?2*1024*1024:2048)||!suffix.test(f.name))){say(mimePreview?typed.limit:t.limit);file.focus();return;}
  say('');review.replaceChildren();
  for(const f of picked){
   const label=document.createElement('label'),span=document.createElement('span'),select=document.createElement('select');
   label.className='field';span.textContent=t.category+' '+f.name;
   for(const [i,k] of pfCategories.entries())if(!visit()||i<2){const o=document.createElement('option');o.value=k;o.textContent=t.categories[i];select.append(o);}
   label.append(span,select);review.append(label);
  }
  step(1);
 });
 form.querySelector('[data-pf-back]').addEventListener('click',()=>step(0));
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(steps[1].hidden||steps[1].disabled)return;
  const selections=[...review.querySelectorAll('select')].map(x=>x.value),target=visit();steps[1].disabled=true;
  let saved=0;
  try{
   const visitArgs=target?{visit:target}:{};
   if(mimePreview){
    // Upload in sequence: the wizard can select five files but never sends more than one in a request.
    for(const category of selections){
     const f=picked[0];
     await api('profile-files',{files:[{name:f.name,category,data:await pfEncode(f)}],...visitArgs});
     saved++;picked.shift();review.firstElementChild?.remove();
    }
   }else{
    const files=await Promise.all(picked.map(async (f,i)=>({name:'sample-'+(i+1)+'.pdf',category:selections[i],data:await pfEncode(f)})));
    await api('profile-files',{files,...visitArgs});
   }
   form.reset();picked=[];review.replaceChildren();step(0);say(t.saved);await load();
  }catch{steps[1].disabled=false;say(saved?typed.partial:t.error);}
 });
 const grants=el.querySelector('[data-pf-grant]');
 grants?.addEventListener('submit',async e=>{
  e.preventDefault();if(!e.submitter?.value)return;
  try{await api('profile-files/grant',{visit:grants.elements.visit.value.trim(),role:grants.elements.role.value,allow:e.submitter.value==='grant'});say(t.permissionSaved);}catch{say(t.error);}
 });
 load();
}
