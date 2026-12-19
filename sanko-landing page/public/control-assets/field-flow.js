// Shared by the private walkthrough and the home server. Only fictional responses.
export const people = {
  'IF-01': {name:'Adunni A.', place:'Ile-Ife', language:'Yoruba', initials:'AA', agent:'Tunde', quote:'We call it Ewe A here. I use the leaves fresh. I would like to keep the rest of the preparation private.'},
  'IL-02': {name:'Bayo K.', place:'Ilesa', language:'English', initials:'BK', agent:'Tunde', quote:'Here we also say Ewe A. I only use the bark, dried. I prefer to keep the other ingredients private.'},
};
export const roles = {agent:'Field agent', practitioner:'Practitioner', owner:'Control Room'};
export const stages = {assigned:'Scheduled', permission:'Consent', draft:'Interview', readback:'Read back', review:'In review', approved:'Approved', returned:'Needs changes', declined:'Declined', withdrawn:'Withdrawn'};
export const questions = [
  ['Local name','What do you call this plant here?', ['Ewe A','Name withheld']],
  ['Plant part','Which part do you use?', ['Leaves','Bark','Uncertain','Withheld']],
  ['Condition','How is that part used?', ['Fresh','Dried','Uncertain','Withheld']],
  ['Preparation','What else may I document?', ['Further details withheld','Unknown']],
];
export function visit(id) {
  if (!Object.hasOwn(people,id)) throw Error('Unknown visit.');
  return {id,stage:'assigned',seq:0,v:0,answers:[],history:[],versions:[],reason:''};
}
export function transition(current, role, input, actor, now=Date.now()) {
  if (!current || !Object.hasOwn(roles,role) || !actor || input?.seq!==current.seq) throw Error('This visit changed. Refresh and check the latest version.');
  const r=structuredClone(current);
  const {action,answers}=input;
  const reason=typeof input.reason==='string' ? input.reason.trim() : '';
  const gate=(who,states)=>{
    if (role!==who || !states.includes(r.stage)) throw Error('This step is unavailable for this role or visit.');
  };
  const note=()=>{
    if (reason.length<3 || reason.length>300) throw Error('Give a reason in 3 to 300 characters.');
    r.reason=reason;
  };
  let event;
  switch(action) {
    case 'start':
      gate('agent',['assigned']);
      r.stage='permission'; event='Visit opened'; break;
    case 'allow':
    case 'decline':
      gate('practitioner',['permission']);
      r.stage=action==='allow'?'draft':'declined';
      event=action==='allow'?'Private written notes permitted':'Declined documentation'; break;
    case 'submit':
      gate('agent',['draft','returned']);
      if (!Array.isArray(answers)||answers.length!==questions.length ||
        !questions.every((q,i)=>q[2].includes(answers[i]))) throw Error('Answer each question or mark it withheld.');
      if (r.v && r.answers.every((x,i)=>x===answers[i])) throw Error('Change the returned answers before sending them back.');
      r.answers=[...answers]; r.v++; r.stage='readback'; r.reason='';
      r.versions.push({v:r.v,answers:[...answers]});event='Sent for read-back';break;
    case 'confirm':
      gate('practitioner',['readback']);
      r.confirmed=r.v; r.stage='review'; event='Confirmed this version';break;
    case 'return':
      if (role==='practitioner') gate(role,['readback']);
      else gate('owner',['review']);
      note();r.stage='returned';delete r.confirmed;event='Returned for correction';break;
    case 'approve':
      gate('owner',['review']);
      if (!r.v || r.confirmed!==r.v) throw Error('Practitioner confirmation required.');
      note(); r.stage='approved';event='Approved for this rehearsal only';break;
    case 'withdraw':
      gate('practitioner',['draft','returned','readback','review','approved']);
      r.answers=[];r.versions=[];r.reason='';delete r.confirmed;
      for (const h of r.history) delete h.note;
      r.stage='withdrawn';event='Permission withdrawn and sample removed';break;
    default: throw Error('Unknown visit action.');
  }
  r.seq++;
  r.history.push({at:now,role,actor,event,v:r.v,...(['approve','return'].includes(action)?{note:reason}:{})});
  return r;
}
