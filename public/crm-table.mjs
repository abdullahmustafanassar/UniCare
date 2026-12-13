import {downloadWorkbook} from './crm-xlsx.mjs';
const escape=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const states=new Map(), data=new Map();
const fold=x=>String(x??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
export function tableResults(rows,{q='',column=-1,direction=1}={}){
 const words=fold(q).trim().split(/\s+/).filter(Boolean);
 const out=rows.filter(r=>!words.length||words.every(w=>fold(r.cells.join(' ')).includes(w)));
 if(column>=0)out.sort((a,b)=>direction*collator.compare(a.cells[column]??'',b.cells[column]??''));
 return out;
}
export function resetCrmTables(){states.clear();data.clear();}
export function crmTable(key,{label,headers,rows,archive}){
 data.set(key,{label,headers,rows,archive});
 return '<section class="crm-table" data-crm-table="'+escape(key)+'" aria-label="'+escape(label)+' table tools"></section>';
}
const ebtn=(cmd,label,extra='')=>'<button type="button" class="secondary" data-crm-cmd="'+cmd+'" '+extra+'>'+label+'</button>';
function loadState(key){
 const state=states.get(key)??{q:'',column:-1,direction:1,size:10,page:0,selected:new Set()};
 states.set(key,state);return state;
}
export function mountCrmTables(root,{onArchive,onError}){
 for(const el of root.querySelectorAll('[data-crm-table]:not([data-ready])')){
  const key=el.dataset.crmTable, conf=data.get(key);
  if(!conf)continue;
  el.dataset.ready='1';
  const {label,headers,rows,archive}=conf,s=loadState(key);
  const ids=new Set(rows.map(r=>r.id));
  for(const id of s.selected)if(!ids.has(id))s.selected.delete(id);
  const actions=rows.some(r=>r.actions);
  const width=headers.length+(actions?2:1);
  el.innerHTML='<div class="crm-table-tools"><label class="field">Search '+escape(label)+'<input type="search" class="crm-search" maxlength="150" placeholder="Search records" value="'+escape(s.q)+'"></label><label class="field">Rows per page<select class="crm-page-size">'+[10,25,50].map(n=>'<option'+(s.size===n?' selected':'')+'>'+n+'</option>').join('')+'</select></label><div class="crm-table-actions">'+ebtn('export','Export to Excel')+ebtn('clear','Clear selection')+(archive?ebtn('archive','Archive selected'):'')+'</div></div>'+
   '<div class="crm-table-selection"><span class="crm-selection-count" aria-live="polite"></span>'+(archive?' <span>Archiving removes eligible records from active use without erasing their history.</span>':'')+'</div>'+
   '<div class="data-scroll crm-table-scroll" tabindex="0" role="region" aria-label="'+escape(label)+'"><table><caption>'+escape(label)+'</caption><thead><tr><th scope="col"><input type="checkbox" class="crm-select-page" aria-label="Select all rows on this page"></th>'+headers.map((h,i)=>'<th scope="col"><button type="button" data-crm-sort="'+i+'">'+escape(h)+' <span aria-hidden="true">↕</span></button></th>').join('')+(actions?'<th scope="col">Actions</th>':'')+'</tr></thead><tbody></tbody></table></div>'+
   '<div class="crm-table-pages"><span class="crm-count" aria-live="polite"></span><nav aria-label="'+escape(label)+' pagination">'+ebtn('prev','Previous')+' <span class="crm-page"></span> '+ebtn('next','Next')+'</nav></div>';
  let filtered=[],page=[];
  function controls(){
   const selected=s.selected.size,selAll=el.querySelector('.crm-select-page'),checked=page.filter(r=>s.selected.has(r.id)).length;
   selAll.disabled=!page.length;selAll.checked=!!page.length&&checked===page.length;selAll.indeterminate=checked>0&&checked<page.length;
   el.querySelector('.crm-selection-count').textContent=selected+' selected';
   const exp=el.querySelector('[data-crm-cmd="export"]');
   exp.disabled=!(selected||filtered.length);exp.textContent=selected?'Export selected to Excel':'Export to Excel';
   el.querySelector('[data-crm-cmd="clear"]').disabled=!selected;
   if(archive)el.querySelector('[data-crm-cmd="archive"]').disabled=!rows.some(r=>s.selected.has(r.id)&&r.archivable);
  }
  function refresh(){
   filtered=tableResults(rows,s);
   const pages=Math.max(1,Math.ceil(filtered.length/s.size));s.page=Math.min(Math.max(s.page,0),pages-1);
   const start=s.page*s.size;page=filtered.slice(start,start+s.size);
   el.querySelector('tbody').innerHTML=page.length?page.map(row=>'<tr><td><input type="checkbox" class="crm-select-row" value="'+escape(row.id)+'" aria-label="Select '+escape(row.cells[0])+'"'+(s.selected.has(row.id)?' checked':'')+'></td>'+row.cells.map((value,i)=>i===0?'<th scope="row">'+escape(value)+'</th>':'<td>'+escape(value)+'</td>').join('')+(actions?'<td><div class="crm-row-actions">'+(row.actions??'')+'</div></td>':'')+'</tr>').join(''):'<tr><td colspan="'+width+'">No matching records.</td></tr>';
   el.querySelectorAll('[data-crm-sort]').forEach((b,i)=>{const active=i===s.column;b.parentElement.setAttribute('aria-sort',active?(s.direction===1?'ascending':'descending'):'none');b.lastElementChild.textContent=active?(s.direction===1?'↑':'↓'):'↕';});
   el.querySelector('.crm-page').textContent='Page '+(s.page+1)+' of '+pages;
   el.querySelector('.crm-count').textContent=filtered.length?'Showing '+(start+1)+'–'+(start+page.length)+' of '+filtered.length+' records':'0 records';
   el.querySelector('[data-crm-cmd="prev"]').disabled=!s.page;
   el.querySelector('[data-crm-cmd="next"]').disabled=s.page>=pages-1;
   controls();
  }
  el.addEventListener('input',e=>{if(!e.target.matches('.crm-search'))return;s.q=e.target.value;s.page=0;refresh();});
  el.addEventListener('change',e=>{
   const x=e.target;
   if(x.matches('.crm-page-size')){s.size=Number(x.value);s.page=0;refresh();return;}
   if(x.matches('.crm-select-row')){if(x.checked)s.selected.add(x.value);else s.selected.delete(x.value);controls();return;}
   if(x.matches('.crm-select-page')){for(const row of page){if(x.checked)s.selected.add(row.id);else s.selected.delete(row.id);}el.querySelectorAll('.crm-select-row').forEach(input=>input.checked=s.selected.has(input.value));controls();}
  });
  el.addEventListener('click',e=>{
   const sort=e.target.closest('[data-crm-sort]');
   if(sort){const column=Number(sort.dataset.crmSort);s.direction=s.column===column?-s.direction:1;s.column=column;s.page=0;refresh();return;}
   const cmd=e.target.closest('[data-crm-cmd]')?.dataset.crmCmd;
   try{
    if(cmd==='prev'||cmd==='next'){s.page+=cmd==='prev'?-1:1;refresh();}
    if(cmd==='clear'){s.selected.clear();refresh();}
    if(cmd==='export'){
     const chosen=s.selected.size?rows.filter(r=>s.selected.has(r.id)):filtered;
     if(chosen.length)downloadWorkbook({filename:'UniCare-'+key,sheet:label,headers,rows:chosen.map(r=>r.cells)});
    }
    if(cmd==='archive'&&archive){const chosen=rows.filter(r=>r.archivable&&s.selected.has(r.id));if(chosen.length)onArchive(archive,chosen.map(r=>r.id),s.selected.size-chosen.length,()=>s.selected.clear());}
   }catch(error){onError(error.message);}
  });
  refresh();
 }
}
