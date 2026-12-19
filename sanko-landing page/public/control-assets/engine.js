// The founder desk receives research summaries only. Never import account or workflow data.
const check=(ok)=>{if(!ok)throw Error('Check the research or planning file. No changes made.');};
function text(s,max=1800){check(typeof s==='string'&&s.length<=max);return s;}
const day=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function url(s){
  const u=new URL(text(s,2048));
  check(u.protocol==='https:'&&!u.username&&!u.password);
  return u.href;
}
export function offset(iso,days) {
  const d=new Date(iso+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
export const monday=d=>offset(d,-((new Date(d+'T12:00:00Z').getUTCDay()+6)%7));
export function packet(p){
  check(p.kind==='sanko-growth-1'&&Array.isArray(p.opportunities)&&p.opportunities.length<=1000&&Array.isArray(p.briefs)&&p.briefs.length<=12);
  const opportunities=p.opportunities.map(o=>{
    check(/^[a-z0-9-]{2,90}$/.test(text(o.id))&&day(o.checkedAt)&&(!o.deadline||(day(o.deadline)||(/^20\d\d-\d\d-\d\dT/.test(text(o.deadline,48))&&Number.isFinite(Date.parse(o.deadline)))))&&o.sources.length);
    const item={id:o.id,deadline:o.deadline||null,checkedAt:o.checkedAt,url:url(o.sources[0].url)};
    for(const key of ['title','funder','availability','verification','route','priority','summary','risk','nextAction','deadlineLabel','valueLabel','eligibility'])item[key]=text(o[key]);
    return item;
  });
  check(new Set(opportunities.map(o=>o.id)).size===opportunities.length);
  const briefs=p.briefs.map(b=>{
    check(day(b.week)&&monday(b.week)===b.week&&b.actions.length>0&&b.actions.length<=5&&b.signals.length<=6);
    return {week:b.week,focus:text(b.focus,240),gate:text(b.gate,320),draft:text(b.draft,1300),
      actions:b.actions.map(a=>{
        check(Number.isInteger(a.day)&&a.day>=0&&a.day<7&&Number.isInteger(a.minutes)&&a.minutes>0&&a.minutes<=300);
        return {day:a.day,minutes:a.minutes,task:text(a.task,360)};
      }),signals:b.signals.map(s=>({title:text(s.title,130),finding:text(s.finding,420),url:url(s.url)}))};
  });
  return {kind:p.kind,opportunities:opportunities.map(({url,...o})=>({...o,sources:[{url}]})),briefs:briefs.sort((a,b)=>b.week.localeCompare(a.week))};
}
export function classify(o,asOf,now=Date.now()){
  if(o.availability==='Closed'||(o.deadline&&(o.deadline.length===10?o.deadline<asOf:Date.parse(o.deadline)<=now)))return 'Closed';
  if(o.checkedAt<offset(asOf,-14)||o.verification!=='Primary source'||o.checkedAt>asOf)return 'Recheck';
  if(o.availability==='Watchlist'||o.availability==='Unverified')return 'Watch';
  if(o.route==='Partner'||o.availability==='Partnership')return 'Partner';
  return ['Open','Rolling'].includes(o.availability)&&o.route==='Direct'?'Direct':'Watch';
}
export function model({cash,income,cost,fee,delivery,units}){
  const margin=fee-delivery;
  const gap=cost-income;
  const net=margin*units-gap;
  return {net,margin,runway:net<0?cash/-net:null,breakEven:gap<=0?0:margin>0?Math.ceil(gap/margin):null,afterYear:cash+net*12};
}
export const formats=['Practitioner invitation','Partner newsletter','Atlas post','Magazine pitch'];
export const milestones=['Draft','Ready','Published','Archived'];
export const scenarios=['Base','Cautious','Expansion'];
export function upgrade(d){
  d.library??=[];
  d.budgets??=[];
  d.stars??=[];
  d.finished??=[];
  d.stage??=0;
  if(d.research)d.research=packet(d.research);
  check(Number.isInteger(d.stage)&&d.stage>=0&&d.stage<10);
  check([d.library,d.budgets,d.stars,d.finished].every(Array.isArray));
  for(const s of [...d.stars,...d.finished])text(s,500);
  for(const p of d.library){
    check(formats.includes(p.format)&&milestones.includes(p.stage)&&day(p.due)&&text(p.name,150).trim()&&text(p.action,1800).trim());
    text(p.metric,900);
  }
  for(const p of d.budgets){
    check(scenarios.includes(p.name));
    for(const k of ['cash','income','cost','fee','delivery','units'])check(Number.isInteger(p[k])&&p[k]>=0&&p[k]<=(k==='units'?10000:10000000000));
  }
  if(d.synced)check(day(d.synced));
  return d;
}
