// Email-safe layout. Hosted images are decorative; essential content is live text.
const emailBrandSite='https://www.unicareegy.com';
const emailBrandEscape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderUniCareEmail({eyebrow,title,preview,body}){
 const year=new Date().getUTCFullYear();
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+emailBrandEscape(title)+'</title></head>'+
 '<body style="margin:0;background:#f0faff;color:#102b46;font-family:Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden;opacity:0">'+emailBrandEscape(preview)+'</div>'+
 '<table width="100%" role="presentation" cellspacing="0" cellpadding="0" style="background:#f0faff"><tr><td align="center" style="padding:22px 10px">'+
 '<table width="100%" role="presentation" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #c7e7f5;border-radius:14px;border-collapse:separate;overflow:hidden">'+
 '<tr><td bgcolor="#102b46" style="padding:0;background:#102b46;color:#fff">'+
 '<img alt="UniCare — Find Care in One Place" src="'+emailBrandSite+'/unicare-email-header.png?v=blue-2fbfff" width="600" style="display:block;width:100%;max-width:600px;height:auto;color:#fff;font-size:18px;font-weight:bold;line-height:1.35;border:0"></td></tr>'+
 '<tr><td style="padding:24px 22px 28px"><p style="color:#075e88;font-size:12px;font-weight:bold;letter-spacing:1.4px;line-height:1.4;text-transform:uppercase;margin:0 0 8px">'+emailBrandEscape(eyebrow)+'</p>'+
 '<h1 style="margin:0 0 13px;font-size:26px;line-height:1.25;color:#102b46">'+emailBrandEscape(title)+'</h1>'+body+'</td></tr>'+
 '<tr><td bgcolor="#102b46" style="padding:20px 22px;color:#e3f3fe;background:#102b46"><p style="margin:0 0 8px;font-size:13px;font-weight:bold">UniCare Egypt</p>'+
 '<p style="margin:0 0 10px;font-size:12px;line-height:1.55;color:#d3e9f7"><a href="'+emailBrandSite+'/" style="color:#2fbfff;text-decoration:underline">Website</a>&nbsp;&nbsp;·&nbsp;&nbsp; <a href="'+emailBrandSite+'/privacy" style="color:#2fbfff;text-decoration:underline">Privacy</a>&nbsp;&nbsp;·&nbsp;&nbsp; <a href="'+emailBrandSite+'/contact" style="color:#2fbfff;text-decoration:underline">Contact</a></p>'+
 '<img src="'+emailBrandSite+'/unicare-email-social.png" alt="Facebook, Instagram, X, LinkedIn" width="165" height="36" style="display:block;max-width:100%;height:auto;color:#d3e9f7;font-size:11px">'+
 '<p style="margin:11px 0 0;font-size:11px;color:#b9d7e9">© '+year+' UniCare Egypt. All rights reserved.</p></td></tr></table></td></tr></table></body></html>';
}
