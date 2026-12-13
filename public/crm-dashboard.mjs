const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>new Intl.NumberFormat('en-EG').format(n);
const number=n=>Number.isFinite(n)&&n>=0?n:0;
const sum=rows=>rows.reduce((n,r)=>n+number(r.count),0);
const dateLabel=day=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
const colors=['#339fcb','#30a68f','#bb6f9d','#a87bda','#7a92a5'];
const labels=(rows,dates=false)=>'<ul class="dash-legend">'+rows.map((r,i)=>'<li><i class="dash-color-'+(dates?0:i%colors.length)+'" aria-hidden="true"></i><span>'+esc(dates?dateLabel(r.label):r.label)+'</span><strong>'+fmt(number(r.count))+'</strong></li>').join('')+'</ul>';
const block=(id,title,sub,body)=>'<section class="dash-card" aria-labelledby="dash-'+id+'"><h2 id="dash-'+id+'">'+title+'</h2><p class="dash-caption">'+sub+'</p>'+body+'</section>';
const empty=s=>'<p class="dash-empty">'+esc(s)+'</p>';
const actions=[['patient','Active patient accounts','account'],['doctor','Listed doctors','doctor'],['facility','Listed facilities','facility'],['article','Published articles','article']];
const go=(label,id,cl='dash-link')=>'<button type="button" class="'+cl+'" data-action="cms-kind" data-id="'+id+'">'+esc(label)+'</button>';
function line(rows){
 const max=Math.max(1,...rows.map(r=>number(r.count))), step=Math.max(1,Math.ceil(max/4)), ceiling=step*4;
 const pos=(r,i)=>[38+i*340/Math.max(1,rows.length-1),110-88*number(r.count)/ceiling];
 const points=rows.map((r,i)=>pos(r,i).join(',')).join(' ');
 const grid=Array.from({length:5},(_,i)=>{const y=110-22*i;return '<path d="M38 '+y+'H378" class="dash-gridline"/><text x="32" y="'+(y+4)+'" text-anchor="end">'+step*i+'</text>';}).join('');
 const ticks=rows.map((r,i)=>i===0||i===Math.round((rows.length-1)/2)||i===rows.length-1?'<text x="'+pos(r,i)[0]+'" y="132" text-anchor="'+(i===0?'start':i===rows.length-1?'end':'middle')+'">'+esc(dateLabel(r.label))+'</text>':'').join('');
 const dots=rows.map((r,i)=>{const [x,y]=pos(r,i);return '<circle cx="'+x+'" cy="'+y+'" r="3.2"><title>'+esc(dateLabel(r.label))+': '+fmt(number(r.count))+'</title></circle>';}).join('');
 return (sum(rows)?'':empty('No upcoming confirmed visits in this period.'))+'<svg viewBox="0 0 390 142" class="dash-line" aria-hidden="true">'+grid+ticks+'<polyline points="'+points+'"/>'+dots+'</svg><details class="dash-details"><summary>Daily counts</summary>'+labels(rows,true)+'</details>';
}
function donut(rows){
 const total=sum(rows);let start=0;
 const sections=rows.flatMap((r,i)=>{if(!number(r.count))return [];const size=r.count/total*100;const segment='<circle cx="50" cy="50" r="40" pathLength="100" stroke="'+colors[i%colors.length]+'" stroke-dasharray="'+size+' '+(100-size)+'" stroke-dashoffset="'+(-start)+'"/>';start+=size;return [segment];});
 return '<div class="dash-donut-layout"><div class="dash-donut"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" class="dash-ring-base"/>'+sections.join('')+'</svg><div><strong>'+fmt(total)+'</strong><span>reservations</span></div></div>'+labels(rows)+'</div>'+(total?'':empty('No reservation records yet.'));
}
function bars(rows){
 const max=Math.max(1,...rows.map(r=>number(r.count)));
 return '<ul class="dash-bar-list">'+rows.map((r,i)=>'<li><span>'+esc(r.label)+'</span><svg class="dash-bar-track" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect width="'+number(r.count)/max*100+'" height="10" fill="'+colors[i%colors.length]+'"/></svg><strong>'+fmt(number(r.count))+'</strong></li>').join('')+'</ul>'+(sum(rows)?'':empty('No facilities are listed yet.'));
}
function stacked(rows){
 const total=sum(rows);
 let start=0;
 const segments=rows.map((r,i)=>{if(!number(r.count))return '';const width=r.count/total*100, x=start;start+=width;return '<rect x="'+x+'" width="'+width+'" height="14" fill="'+colors[i]+'"/>';}).join('');
 return '<svg class="dash-stacked" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true">'+segments+'</svg>'+labels(rows)+(total?'':empty('No claims have been submitted or marked paid.'));
}
function carousel(news){
 const controls=news.length>1?'<div class="dash-carousel-actions"><button type="button" data-news-step="-1" aria-label="Previous news item">‹</button><button type="button" data-news-step="1" aria-label="Next news item">›</button></div>':'';
 const slides=news.map(({tag,title,copy,cta,section,image,alt,source},i)=>{
  const approvedPhoto=/^\/blog-photos\/A\d{2,6}\.webp$/.test(image??'');
  const credit=/^https:\/\/www\.pexels\.com\/photo\/[a-z0-9-]+-\d+\/$/.test(source??'');
  const picture=approvedPhoto?'<figure class="dash-news-figure"><img class="dash-news-photo" src="'+esc(image)+'" alt="'+esc(alt)+'" width="960" height="540" loading="lazy">'+(credit?'<figcaption>Illustrative photo · <a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">Pexels</a></figcaption>':'')+'</figure>':'';
  const action=['facility','claim','article'].includes(section)&&cta?go(cta,section):'';
  return '<article class="dash-slide" data-news-slide role="group" aria-roledescription="slide" aria-label="'+(i+1)+' of '+news.length+'"'+(i?' hidden':'')+'>'+picture+'<span class="dash-tag">'+esc(tag)+'</span><h3>'+esc(title)+'</h3><p>'+esc(copy)+'</p>'+action+'</article>';
 }).join('');
 const dots=news.length>1?'<div class="dash-pagination" aria-label="Choose a news item">'+news.map((_,i)=>'<button type="button" data-news-index="'+i+'" aria-label="News item '+(i+1)+'" aria-pressed="'+(i===0)+'"></button>').join('')+'</div>':'';
 return '<section class="dash-card dash-news" aria-labelledby="dash-news"'+(news.length>1?' aria-roledescription="carousel"':'')+'><div class="dash-card-head"><h2 id="dash-news">UniCare news</h2>'+controls+'</div><div aria-live="polite">'+(slides||empty('No news is available.'))+'</div>'+dots+'</section>';
}
function articlesList(articles){
 return '<section class="dash-card dash-blog" aria-labelledby="dash-blog"><div class="dash-card-head"><h2 id="dash-blog">Latest blog articles</h2>'+go('Manage blog','article')+'</div><p class="dash-caption">Published patient education from the UniCare blog.</p>'+(articles.length?'<ul>'+articles.map(a=>{
 const photo=/^\/(?:blog-images\/A\d{2}\.svg|blog-photos\/A\d{2,6}\.webp)$/.test(a.image??'');
 return '<li><a href="/article/'+encodeURIComponent(a.id)+'">'+(photo?'<img src="'+esc(a.image)+'" alt="" width="68" height="44" loading="lazy">':'<span class="dash-article-icon" aria-hidden="true">✦</span>')+'<span><small>'+esc(a.category)+'</small><strong>'+esc(a.title)+'</strong></span><span class="dash-arrow" aria-hidden="true">↗</span></a></li>';
 }).join('')+'</ul>':empty('No articles are published yet.'))+'</section>';
}
export function dashboardMarkup(data,articles,inputError=false){
 const stamp=data?.updatedAt?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(data.updatedAt))+' Cairo time':'';
 const cards=actions.map(([key,label,id])=>'<div class="dash-metric"><span>'+label+'</span><strong>'+(data?fmt(number(data.totals[key])):'—')+'</strong>'+go('View '+label.toLowerCase(),id)+'</div>').join('');
 return '<div class="crm-dash"><header class="dash-heading"><div><p>UniCare administration</p><h1>CRM dashboard</h1><div>Track reservations, care listings, and publishing at a glance.</div></div><div class="dash-refresh">'+(stamp?'<small>Updated '+esc(stamp)+'</small>':'')+'<button type="button" class="secondary" data-action="cms-refresh">Refresh dashboard</button></div></header>'+
  '<p class="dash-note">Insights reflect demo data. Claims and payments are simulated.</p>'+
  (data?.sampleReservations?'<p class="dash-note">'+fmt(number(data.sampleReservations))+' read-only simulated reservations and their synthetic records are included in these counts.</p>':'')+
  (inputError?'<p class="notice-box" role="status">Insights are temporarily unavailable. Refresh to try again.</p>':'')+
  '<div class="dash-metrics">'+cards+'</div>'+
  (data?'<div class="dash-charts" aria-label="CRM insight charts">'+
    block('appointments','Upcoming appointments','Confirmed visits over the next 14 days, by Cairo appointment date.',line(data.upcoming))+
    block('status','Reservation status','All stored reservations, grouped by current status.',donut(data.reservations))+
    block('network','Facility directory','Published and sample listings by facility type.',bars(data.network))+
    block('claims','Insurance claims','Submitted versus paid demo claims, across all reservations.',stacked(data.claims))+'</div>':'')+
  '<div class="dash-feed">'+carousel(data?.news??[])+articlesList(articles)+'</div></div>';
}
export function mountDashboard(root){
 const region=root.querySelector('.dash-news');if(!region)return;
 const slides=[...region.querySelectorAll('[data-news-slide]')],tabs=[...region.querySelectorAll('[data-news-index]')];let current=0;
 const show=i=>{current=(i+slides.length)%slides.length;slides.forEach((slide,j)=>{slide.hidden=j!==current;tabs[j].setAttribute('aria-pressed',String(j===current));});};
 region.addEventListener('click',e=>{const el=e.target.closest('button');if(!el)return;if(el.dataset.newsStep)show(current+Number(el.dataset.newsStep));if(el.dataset.newsIndex!=null)show(Number(el.dataset.newsIndex));});
 region.addEventListener('keydown',e=>{if(!e.target.matches('[data-news-step],[data-news-index]')||!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();show(current+(e.key==='ArrowLeft'?-1:1));if(e.target.matches('[data-news-index]'))tabs[current].focus();});
}
