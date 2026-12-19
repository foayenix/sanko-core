'use strict';
// Closed rehearsal. No link to the production Vault, care data, messaging or models.
const {readFileSync}=require('node:fs');
const express=require('express');
const { randomBytes }=require('node:crypto');
const { join }=require('node:path');
const { isOwner }=require('../utils/isOwner');
const { people, visit, transition }=require('../../sanko-landing page/public/control-assets/field-flow.js');
const assets=join(__dirname,'../../sanko-landing page/public');
const ttl=30*60*1000;

function rehearsal(clock=Date.now) {
  // Process-local, two fixed visits. Restart clears all data and grants.
  const rows=new Map(Object.keys(people).map(id=>[id,visit(id)]));
  const grants=new Map();
  function revoke(id,role) {
    for (const [key,g] of grants) if(g.id===id&&(!role||g.role===role)) grants.delete(key);
  }
  function mount(auth) {
    const owner=Boolean(auth);
    const router=express.Router();
    router.use((_req,res,next)=>{
      res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
        'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'"});
      next();
    });
    if(owner) router.use(auth,(req,res,next)=>isOwner(req.operator)?next():res.sendStatus(403));
    const base=owner?'/admin/field':'/field';
    router.get('/',(_req,res)=>res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow">
      <title>Sanko Field · Rehearsal</title><link rel="stylesheet" href="${base}/room.css">
      <link rel="stylesheet" href="${base}/field.css"><script src="${base}/theme.js"></script>
      <script type="module" src="${base}/field.js"></script></head><body>
      <header><div class="bar"><strong>SANKO</strong>${owner?'<a href="/admin/">← Control Room</a>':''}
      <div class="themes" role="radiogroup" aria-label="Appearance" hidden>
      ${['Light','Dark','System'].map(n=>'<label><input type="radio" name="theme" value="'+n.toLowerCase()+'"><span>'+n+'</span></label>').join('')}</div></div></header>
      <main id="sanko-field" data-mode="${owner?'owner':'guest'}"></main></body></html>`));
    for (const name of ['room.css','field.css']) {
      router.get('/'+name,(_req,res)=>res.type('css').send(readFileSync(join(assets,'control-assets',name),'utf8').replaceAll('/fonts/',base+'/fonts/')));
    }
    for (const file of ['field.svg','field-flow.js','theme.js','field.js']) {
      router.get('/'+file,(_req,res)=>res.sendFile(join(assets,'control-assets',file)));
    }
    for(const name of ['archivo-variable','ibm-plex-mono-semibold','lora-latin-400-italic']) {
      router.get('/fonts/'+name+'.woff2',(_req,res)=>res.sendFile(join(assets,'fonts',name+'.woff2')));
    }
    router.post('/api',express.json({limit:'4kb'}),(req,res)=>{
      if(req.get('X-Sanko-Field')!=='1'||!req.is('application/json')||!req.body) return res.sendStatus(400);
      const now=clock();
      const {id,action,seq}=req.body;
      const g=owner?{role:'owner',actor:req.operator.ref}:grants.get(req.get('X-Visit-Code'));
      if(!g||(!owner&&(g.expiry<=now||(action!=='refresh'&&g.id!==id)))) return res.sendStatus(403);
      const row=rows.get(id);
      let issued;
      if(action!=='refresh') {
        if(!row||row.seq!==seq) return res.sendStatus(409);
        if(owner&&['invite-agent','invite-practitioner'].includes(action)) {
          const role=action.slice(7);
          revoke(id,role);
          const code=randomBytes(18).toString('base64url');
          grants.set(code,{id,role,actor:role==='agent'?people[id].agent:people[id].name,expiry:now+ttl});
          issued={role,code};
        } else if(owner&&['revoke','restart'].includes(action)) {
          revoke(id);
          if(action==='restart') rows.set(id,{...visit(id),seq:seq+1});
        } else {
          try {
            rows.set(id,transition(row,g.role,req.body,g.actor,now));
          } catch {return res.sendStatus(409);}
        }
      }
      const records=owner?[...rows.values()].map(r=>{
        if(['approved','review'].includes(r.stage)) return r;
        // The owner sees progress, never the unconfirmed interview or private corrections.
        return {...r,answers:[],versions:[],reason:'',history:r.history.map(h=>({...h,note:undefined}))};
      }):[rows.get(g.id)];
      return res.json({records,role:g.role,issued,remaining:owner?undefined:g.expiry-now});
    });
    return router;
  }
  return {ownerRoom:auth=>{if(typeof auth!=='function') throw Error('Authentication required');return mount(auth);},guestRoom:()=>mount(null)};
}
module.exports={rehearsal,...rehearsal()};
