const API='/api/contact-email';
const TOPICS=['General enquiry','Website feedback','Partnership enquiry'];
const OFFLINE='The email form is not accepting messages yet.';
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
   '<h2 id="enquiry-title">Send a general enquiry</h2>'+
   '<p id="enquiry-scope">Ask about UniCare, share website feedback, or discuss a partnership.</p>'+
   '<form id="general-contact" aria-describedby="enquiry-warning"><p id="enquiry-status" class="notice-box" role="status" aria-live="polite">Checking whether the email form is available…</p>'+
   '<fieldset disabled><legend class="sr-only">Contact details</legend><div class="uc-contact-fields">'+
   '<label class="field"><span>Name</span><input name="name" autocomplete="name" required maxlength="100"></label>'+
   '<label class="field"><span>Reply email</span><input type="email" name="email" autocomplete="email" required maxlength="180"></label>'+
   '<label class="field"><span>Topic</span><select name="topic" required><option value="">Choose a topic</option>'+TOPICS.map(t=>'<option>'+t+'</option>').join('')+'</select></label>'+
   '<label class="field uc-contact-message"><span>Message</span><textarea name="message" required minlength="10" maxlength="1600" rows="5" aria-describedby="enquiry-warning"></textarea></label>'+
   '<label class="uc-contact-trap" aria-hidden="true">Leave empty<input name="website" tabindex="-1" autocomplete="off"></label>'+
   '<label class="uc-contact-consent"><input type="checkbox" name="consent" required><span>You may use my email to confirm and respond to this enquiry. I have not included any sensitive information.</span></label>'+
   '<div class="uc-contact-verification" data-verification></div>'+
   '<button type="submit" class="btn" disabled>Send enquiry</button></div></fieldset></form></section>'+
   '<aside class="panel uc-contact-aside" aria-labelledby="enquiry-help"><p class="eyebrow">General correspondence</p><h2 id="enquiry-help">Before you write</h2>'+
   '<p id="enquiry-warning">Do not include health information, medical records, insurance or national ID numbers, or any other sensitive personal details. No files are accepted.</p>'+
   '<p>This form is not monitored for emergencies and cannot provide medical advice. For urgent care, contact your local emergency service or healthcare provider directly.</p>'+
   '<p>UniCare uses your name, email address and message to confirm and respond to your enquiry. Cloudflare Turnstile helps protect the form against spam. Read the <a href="https://developers.cloudflare.com/turnstile/reference/turnstile-privacy-addendum/">Cloudflare Turnstile Privacy Addendum</a>.</p></aside></div>';
}

export function setupEnquiry(form){
  if(!form||form.dataset.ready)return;
  form.dataset.ready='1';
  const status=form.querySelector('[role=status]'), fieldset=form.querySelector('fieldset');
  const mount=form.querySelector('[data-verification]'), button=form.querySelector('button[type=submit]');
  let api,widget,token='',pending=false,ready=false;
  const set=(message,visible=true)=>{status.textContent=message;status.hidden=!visible;};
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
  if(!/^\/contact\/?$/.test(location.pathname)){set('Open the Contact Us page directly to use the email form.');return;}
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
        sitekey:cfg.siteKey,action:'unicare-contact',size:matchMedia('(max-width: 460px)').matches?'compact':'normal',
        theme:document.documentElement.dataset.theme==='dark'?'dark':'light',
        'response-field':false,
        callback:value=>{
          token=value;update();
          if(status.textContent==='Complete the verification to send your enquiry.')set('',false);
        },
        'expired-callback':()=>{token='';update();set('Verification expired. Please try it again.');},
        'error-callback':()=>{token='';update();set('Verification could not complete. Please refresh and try again.');}
      });
    }catch(e){set(e.message||OFFLINE);ready=false;fieldset.disabled=true;update();}
  })();
}
