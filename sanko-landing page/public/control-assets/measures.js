export const emptyDesk = () => ({v:1,done:[],partners:[],tests:[],scores:[],cohort:'First five'});

export function metrics(s) {
  const targets=s.cohort==='First five'?[5,5,4,3,3]:[25,22,20,15,13];
  const values=[s.enrolled,s.started,s.saved,s.five,s.returned];
  const completed=values.every((n,i)=>n>=targets[i]);
  return {targets,values,completed,cost:s.returned?s.cost/s.returned:null,
    status:s.incidents?'pause':!s.mature?'wait':completed?'review':'repeat'};
}
function requireValid(ok,message) {
  if(!ok) throw Error(message);
}
export function validate(data,total) {
  const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12;
  const text=t=>typeof t==='string'&&t.length<=1000;
  const day=s=>text(s)&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  const cohort=t=>['First five','Founding 25'].includes(t);
  requireValid(data.v===1&&cohort(data.cohort)&&[data.done,data.partners,data.tests,data.scores].every(Array.isArray)&&data.done.every(n=>count(n)&&n<total)&&new Set(data.done).size===data.done.length,'Invalid workspace.');
  for(const p of [...data.partners,...data.tests]) requireValid(text(p.name)&&p.name.trim()&&text(p.action)&&p.action.trim()&&day(p.due),'Please give a name, action and valid review date.');
  for(const p of data.partners) requireValid(['Prospect','In conversation','Proposal','Agreed','Delivered','Renewed','Closed'].includes(p.stage)&&count(p.amount),'Check stage and value.');
  for(const p of data.tests) requireValid(['Planned','Running','Repeat','Adopt','Stop'].includes(p.stage)&&text(p.result)&&text(p.channel)&&[p.wins,p.seen,p.target,p.sample].every(count)&&p.target>0&&p.target<=p.sample&&p.wins<=p.seen&&p.seen<=p.sample,'Successes cannot exceed observations. Observations and target must fit the sample.');
  for(const s of data.scores) {
    const {values,targets}=metrics(s);
    requireValid(day(s.date)&&cohort(s.cohort)&&text(s.note)&&typeof s.mature==='boolean'&&[...values,s.incidents,s.cost,s.minutes].every(count),'Check the snapshot fields.');
    requireValid(s.enrolled>0&&s.enrolled<=targets[0]&&s.started<=s.enrolled&&s.saved<=s.started&&s.five<=s.saved&&s.returned<=s.saved,'Check cohort size and counts. Five saves and returns each require a first save.');
  }
}
