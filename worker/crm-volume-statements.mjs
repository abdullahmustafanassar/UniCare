export const volumeMarker='crm-volume-synthetic-v1';
export const volumeBounds={accounts:200,records:370,documents:300,slots:1100,bookings:1000};
const defs={
 accounts:['id','username','role','display','salt','secret','active','lookup'],
 records:['kind','id','data'],documents:['id','account','template','name','content','created'],
 slots:['id','doctor','date','time'],bookings:['id','patient','slot','state','data']
};
const json=JSON.stringify;
// Execute the entire ordered result as one writer-mode libSQL batch.
// A transaction-local guard aborts via the records.kind NOT NULL constraint.
export function crmVolumeStatements({today,plans,volumes}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(today))throw Error('Fixture generation date missing');
 for(const [table,n] of Object.entries(volumeBounds))if(volumes[table]?.length!==n)throw Error('Unexpected fixture count for '+table);
 if(plans.length!==3)throw Error('Expected the three seeded plan IDs');
 const complete="EXISTS (SELECT 1 FROM records WHERE kind='internal' AND id='"+volumeMarker+"')";
 const sql=[];
 const guard=(condition,args=[])=>sql.push({sql:"INSERT INTO records(kind,id,data) SELECT NULL,'fixture-guard','{}' WHERE "+condition,args});
 const count=(table,n)=>"(SELECT count(*) FROM "+table+" WHERE id GLOB 'qa-live-*')<>"+n;
 const counts=Object.entries(volumeBounds).map(([table,n])=>count(table,n)).join(' OR ');
 guard(complete+' AND ('+counts+')');
 guard('NOT '+complete+' AND ('+Object.keys(volumeBounds).map(t=>count(t,0)).join(' OR ')+')');
 guard('NOT '+complete+" AND EXISTS (SELECT 1 FROM json_each(?) p WHERE NOT EXISTS(SELECT 1 FROM records r WHERE r.kind='insurer' AND r.id=json_extract(p.value,'$[0]') AND json_extract(r.data,'$.plan')=json_extract(p.value,'$[1]') AND json_extract(r.data,'$.active')=1))",[json(plans)]);
 guard('NOT '+complete+" AND date(?,'+1 day')<=date('now','+3 hours')",[today]);
 for(const [table,columns] of Object.entries(defs)){
  const rows=volumes[table];
  for(let i=0;i<rows.length;i+=100)sql.push({sql:
   'INSERT INTO '+table+'('+columns.join(',')+') SELECT '+columns.map((_,j)=>"json_extract(value,'$["+j+"]')").join(',')+
   ' FROM json_each(?) WHERE NOT '+complete,args:[json(rows.slice(i,i+100))]});
 }
 guard('NOT '+complete+' AND ('+counts+')');
 guard("NOT "+complete+" AND (SELECT count(*) FROM occupied_visit_times WHERE id GLOB 'qa-live-*')<>1000");
 for(const [table,filter,n] of [
  ['accounts',"role='patient' AND active=0 AND lookup=0",100],['accounts',"role='doctor' AND active=0 AND lookup=0",100],
  ['records',"kind='facility' AND json_extract(data,'$.type')='Hospital' AND json_extract(data,'$.active')=0",20],
  ['records',"kind='facility' AND json_extract(data,'$.type')='Clinic' AND json_extract(data,'$.active')=0",50],
  ['records',"kind='doctor' AND json_extract(data,'$.active')=0",100],
  ['bookings',"state='Confirmed' AND json_extract(data,'$.qaFixture')=1",1000]
 ])guard("NOT "+complete+" AND (SELECT count(*) FROM "+table+" WHERE id GLOB 'qa-live-*' AND "+filter+")<>"+n);

 sql.push({sql:"INSERT INTO records VALUES ('internal',?,?) ON CONFLICT(kind,id) DO NOTHING",args:[volumeMarker,json({simulated:true,version:1,generated:today,counts:volumeBounds})]});
 return sql;
}
