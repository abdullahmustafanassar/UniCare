const API='/api/contact-email';
const TOPICS=['General enquiry','Website feedback','Partnership enquiry'];
const isArabic=()=>typeof document!=='undefined'&&document.documentElement.lang.toLowerCase()==='ar';
const OFFLINE='The email form is not accepting messages yet.';
const AR=Object.freeze({
  "Send a general enquiry": "أرسل استفسارًا عامًا",
  "Ask about UniCare, share website feedback, or discuss a partnership.": "استفسر عن UniCare، أو شارك ملاحظاتك حول الموقع، أو تواصل معنا بشأن شراكة.",
  "Checking whether the email form is available…": "جارٍ التحقق من توفر نموذج التواصل…",
  "Contact details": "بيانات التواصل",
  "Name": "الاسم",
  "Reply email": "البريد الإلكتروني للرد",
  "Topic": "موضوع الاستفسار",
  "Choose a topic": "اختر موضوعًا",
  "Message": "الرسالة",
  "Leave empty": "اترك هذا الحقل فارغًا",
  "You may use my email to confirm and respond to this enquiry. I have not included any sensitive information.": "أوافق على استخدام بريدي الإلكتروني لتأكيد استلام الاستفسار والرد عليه، وأؤكد أنني لم أُدرج أي معلومات حساسة.",
  "Send enquiry": "إرسال الاستفسار",
  "General correspondence": "استفسارات عامة",
  "Before you write": "قبل الإرسال",
  "Do not include health information, medical records, insurance or national ID numbers, or any other sensitive personal details. No files are accepted.": "يرجى عدم إدراج أي معلومات صحية أو سجلات طبية أو أرقام تأمين أو رقم قومي أو أي بيانات شخصية حساسة. لا يمكن إرفاق ملفات.",
  "This form is not monitored for emergencies and cannot provide medical advice. For urgent care, contact your local emergency service or healthcare provider directly.": "هذا النموذج غير مخصص للطوارئ ولا يقدّم استشارات طبية. إذا كنت بحاجة إلى رعاية عاجلة، فتواصل مباشرة مع خدمات الطوارئ المحلية أو مع مقدم الرعاية الصحية.",
  "UniCare uses your name, email address and message to confirm and respond to your enquiry. Cloudflare Turnstile helps protect the form against spam. Read the ": "يستخدم UniCare اسمك وبريدك الإلكتروني ورسالتك لتأكيد استلام استفسارك والرد عليه. تساعد خدمة Cloudflare Turnstile في حماية النموذج من الرسائل المزعجة. اقرأ ",
  "Cloudflare Turnstile Privacy Addendum": "ملحق خصوصية Cloudflare Turnstile",
  "General enquiry": "استفسار عام",
  "Website feedback": "ملاحظات حول الموقع",
  "Partnership enquiry": "استفسار بشأن شراكة",
  "The email form is not accepting messages yet.": "نموذج التواصل لا يستقبل الرسائل حاليًا.",
  "Verification is temporarily unavailable.": "خدمة التحقق غير متاحة مؤقتًا.",
  "Verification could not load. Check your connection and refresh the page.": "تعذّر تحميل خدمة التحقق. تحقق من اتصالك بالإنترنت وأعد تحميل الصفحة.",
  "Submitting your enquiry…": "جارٍ إرسال استفسارك…",
  "Could not confirm acceptance. Please try again later.": "تعذّر تأكيد استلام استفسارك. يُرجى المحاولة مرة أخرى لاحقًا.",
  "Your enquiry was accepted. Look for a confirmation email in your inbox.": "تم استلام استفسارك. ابحث عن رسالة التأكيد في بريدك الوارد.",
  "Your enquiry was accepted, but a confirmation email could not be sent. You do not need to resubmit.": "تم استلام استفسارك، لكن تعذّر إرسال رسالة التأكيد. لا داعي لإعادة الإرسال.",
  "Open the Contact Us page directly to use the email form.": "افتح صفحة «اتصل بنا» مباشرة لاستخدام نموذج التواصل.",
  "Complete the verification to send your enquiry.": "أكمل التحقق لإرسال استفسارك.",
  "Verification expired. Please try it again.": "انتهت صلاحية التحقق. يُرجى المحاولة مرة أخرى.",
  "Verification could not complete. Please refresh and try again.": "تعذّر إكمال التحقق. أعد تحميل الصفحة وحاول مرة أخرى.",
  "Open the official UniCare contact page to send a message.": "افتح صفحة التواصل الرسمية في UniCare لإرسال رسالة.",
  "Online enquiries are not enabled yet.": "لم تُفعّل خدمة إرسال الاستفسارات بعد.",
  "Unsupported request.": "هذا الطلب غير مدعوم.",
  "Too many attempts. Please wait a minute and try again.": "محاولات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.",
  "Message is too long.": "الرسالة أطول من الحد المسموح به.",
  "Check the required fields and message length. Do not include ID numbers or medical information.": "تحقق من الحقول المطلوبة وطول الرسالة، ولا تدرج أرقام هوية أو معلومات طبية.",
  "Complete the verification and try again.": "أكمل التحقق ثم حاول مرة أخرى.",
  "Verification expired or failed. Please try again.": "تعذّر التحقق أو انتهت صلاحيته. يُرجى المحاولة مرة أخرى.",
  "Could not confirm that the mail service accepted this enquiry. Please try later.": "تعذّر تأكيد قبول خدمة البريد لاستفسارك. يُرجى المحاولة لاحقًا."
});
const local=text=>isArabic()?(Object.hasOwn(AR,text)?AR[text]:text):text;
let scriptPromise;
function turnstile(){
  if(typeof window.turnstile?.render==='function')return Promise.resolve(window.turnstile);
  if(scriptPromise)return scriptPromise;
  scriptPromise=new Promise((resolve,reject)=>{
    const s=document.createElement('script');
    s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async=true;
    s.onload=()=>window.turnstile?resolve(window.turnstile):reject(new Error('Verification is temporarily unavailable.'));
    s.onerror=()=>{s.remove();reject(new Error('Verification could not load. Check your connection and refresh the page.'));};
    document.head.append(s);
  }).catch(error=>{scriptPromise=undefined;throw error;});
  return scriptPromise;
}
export function enquiryMarkup(){
  return '<div class="uc-contact-grid"><section class="panel uc-contact-form" aria-labelledby="enquiry-title">'+
   '<h2 id="enquiry-title">' + local("Send a general enquiry") + '</h2>'+
   '<p id="enquiry-scope">' + local("Ask about UniCare, share website feedback, or discuss a partnership.") + '</p>'+
   '<form id="general-contact" aria-describedby="enquiry-warning"><p id="enquiry-status" class="notice-box" role="status" aria-live="polite">' + local("Checking whether the email form is available\u2026") + '</p>'+
   '<fieldset disabled><legend class="sr-only">' + local("Contact details") + '</legend><div class="uc-contact-fields">'+
   '<label class="field"><span>' + local("Name") + '</span><input name="name" autocomplete="name" required maxlength="100"></label>'+
   '<label class="field"><span>' + local("Reply email") + '</span><input type="email" name="email" autocomplete="email" dir="ltr" required maxlength="180"></label>'+
   '<label class="field"><span>' + local("Topic") + '</span><select name="topic" required><option value="">' + local("Choose a topic") + '</option>'+TOPICS.map(t=>'<option value="'+t+'">'+local(t)+'</option>').join('')+'</select></label>'+
   '<label class="field uc-contact-message"><span>' + local("Message") + '</span><textarea name="message" dir="auto" required minlength="10" maxlength="1600" rows="5" aria-describedby="enquiry-warning"></textarea></label>'+
   '<label class="uc-contact-trap" aria-hidden="true">' + local("Leave empty") + '<input name="website" tabindex="-1" autocomplete="off"></label>'+
   '<label class="uc-contact-consent"><input type="checkbox" name="consent" required><span>' + local("You may use my email to confirm and respond to this enquiry. I have not included any sensitive information.") + '</span></label>'+
   '<div class="uc-contact-verification" data-verification></div>'+
   '<button type="submit" class="btn" disabled>' + local("Send enquiry") + '</button></div></fieldset></form></section>'+
   '<aside class="panel uc-contact-aside" aria-labelledby="enquiry-help"><p class="eyebrow">' + local("General correspondence") + '</p><h2 id="enquiry-help">' + local("Before you write") + '</h2>'+
   '<p id="enquiry-warning">' + local("Do not include health information, medical records, insurance or national ID numbers, or any other sensitive personal details. No files are accepted.") + '</p>'+
   '<p>' + local("This form is not monitored for emergencies and cannot provide medical advice. For urgent care, contact your local emergency service or healthcare provider directly.") + '</p>'+
   '<p>' + local("UniCare uses your name, email address and message to confirm and respond to your enquiry. Cloudflare Turnstile helps protect the form against spam. Read the ") + '<a href="https://developers.cloudflare.com/turnstile/reference/turnstile-privacy-addendum/">Cloudflare Turnstile Privacy Addendum</a>.</p></aside></div>';
}

export function setupEnquiry(form){
  if(!form||form.dataset.ready)return;
  form.dataset.ready='1';
  const status=form.querySelector('[role=status]'), fieldset=form.querySelector('fieldset');
  const mount=form.querySelector('[data-verification]'), button=form.querySelector('button[type=submit]');
  let api,widget,token='',pending=false,ready=false;
  const set=(message,visible=true)=>{status.textContent=local(message);status.hidden=!visible;};
  const update=()=>{button.disabled=!ready||pending||!token;};
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    e.stopPropagation();
    if(!ready||pending||!token||!form.reportValidity())return;
    pending=true;update();set('Submitting your enquiry…');
    const d=new FormData(form);
    try {
      const r=await fetch(API,{method:'POST',headers:{'content-type':'application/json'},cache:'no-store',body:JSON.stringify({
        name:d.get('name'),email:d.get('email'),topic:d.get('topic'),message:d.get('message'),
        consent:d.get('consent')==='on',website:d.get('website'),token})});
      const payload=await r.json().catch(()=>({}));
      if(r.status!==202||payload.accepted!==true)throw new Error(payload.error||'Could not confirm acceptance. Please try again later.');
      form.reset();
      set(payload.confirmationAccepted===true?'Your enquiry was accepted. Look for a confirmation email in your inbox.'
        :'Your enquiry was accepted, but a confirmation email could not be sent. You do not need to resubmit.');
    }catch(e){set(e.message||'Could not confirm acceptance. Please try again later.');}
    finally{pending=false;token='';update();if(form.isConnected&&widget!==undefined)api?.reset(widget);}
  });
  if(!/^\/(?:ar\/)?contact\/?$/.test(location.pathname)){set('Open the Contact Us page directly to use the email form.');return;}
  (async()=>{
    try {
      const r=await fetch(API,{cache:'no-store'}),cfg=r.ok?await r.json():{};
      if(!form.isConnected)return;
      if(!cfg.enabled||typeof cfg.siteKey!=='string'){set(OFFLINE);return;}
      set('Complete the verification to send your enquiry.');
      ready=true;fieldset.disabled=false;update();
      api=await turnstile();
      if(!form.isConnected)return;
      widget=api.render(mount,{
        sitekey:cfg.siteKey,action:'unicare-contact',language:isArabic()?'ar':'en',size:matchMedia('(max-width: 460px)').matches?'compact':'normal',
        theme:document.documentElement.dataset.theme==='dark'?'dark':'light',
        'response-field':false,
        callback:value=>{
          token=value;update();
          if(status.textContent===local('Complete the verification to send your enquiry.'))set('',false);
        },
        'expired-callback':()=>{token='';update();set('Verification expired. Please try it again.');},
        'error-callback':()=>{token='';update();set('Verification could not complete. Please refresh and try again.');}
      });
    }catch(e){set(e.message||OFFLINE);ready=false;fieldset.disabled=true;update();}
  })();
}
