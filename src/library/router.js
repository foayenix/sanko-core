'use strict';

const express = require('express');
const { join } = require('node:path');
const { homedir } = require('node:os');
const { isOwner } = require('../utils/isOwner');
const { archive } = require('./archive');
const { paperless, limit } = require('./paperless');
const { shelves } = require('./custodian');

const publicRoot=join(__dirname,'..','..','sanko-landing page','public');
const home=join(homedir(),'.sanko','library');

function configured() {
  const { SANKO_PAPERLESS_TOKEN:token, SANKO_PAPERLESS_URL:url, SANKO_LIBRARY_MODEL:model }=process.env;
  if (!token) return;
  const api=paperless(url||'http://127.0.0.1:7320',token);
  return archive(api,home,model);
}
function accepts(name, bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || name.length>160 || name.startsWith('.') ||
    /[\\/]|[\p{Cc}\p{Cf}]/u.test(name)) return false;
  const ext=name.toLowerCase().split('.').pop();
  const signatures={pdf:'255044462d',jpg:'ffd8ff',jpeg:'ffd8ff',png:'89504e470d0a1a0a',
    docx:'504b0304',xlsx:'504b0304',pptx:'504b0304'};
  if (!name.includes('.')) return false;
  if (ext==='txt') return !bytes.includes(0) && !bytes.toString('utf8').includes('\ufffd');
  return Object.hasOwn(signatures,ext)&&bytes.subarray(0,8).toString('hex').startsWith(signatures[ext]);
}
function library(auth, store=configured(), standalone=false) {
  const r=express.Router();
  const wake=()=>store.run().catch(()=>{ /* Keep pending receipts for the next tick. */ });
  if (store) {
    setInterval(wake,10000).unref();
    void wake();
  }
  r.use((req,res,next)=>{
    res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow',
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    next();
  });
  r.use(auth,(req,res,next)=>{
    if (!isOwner(req.operator)) return res.status(403).send('Named owner access required.');
    if (req.method!=='GET' && req.method!=='HEAD' &&
      (req.get('X-Sanko-Admin')!=='1' || (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site')!=='same-origin')))
      return res.sendStatus(403);
    next();
  });
  r.get('/',(req,res)=>{
    if (!req.originalUrl.split('?')[0].endsWith('/')) return res.redirect('/admin/library/');
    res.send(`<!doctype html><html lang="en"><head><meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><title>Sanko Library</title>
      <script src="theme.js"></script><link rel="stylesheet" href="room.css"><link rel="stylesheet" href="library.css">
      <script type="module" src="library.js"></script></head><body>
      <header><div class="bar"><span class="brand">SANKO</span>
      <div class="themes" role="radiogroup" aria-label="Appearance" hidden>${['Light','Dark','System'].map(s=>
        '<label><input type="radio" name="theme" value="'+s.toLowerCase()+'"><span>'+s+'</span></label>').join('')}</div>
      </div></header><main id="library" data-local-library>
      <a class="back" href="${standalone?'https://www.sanko.africa/control-room#library':'/admin/'}">← Control Room</a>
      <div id="catalogue">Opening Library…</div></main></body></html>`);
  });
  for (const file of ['theme.js','room.css','library.css','library.js','lessons.js']) {
    r.get('/'+file,(_req,res)=>res.sendFile(join(publicRoot,'control-assets',file)));
  }
  r.use((req,res,next)=>store?next():res.status(503).json({error:'Paperless isn’t set up. Follow the private server setup guide.'}));
  r.get('/catalogue', async(_req,res)=>{
    let online=true;
    try { await store.check(); } catch { online=false; }
    res.json({ shelves,online,rows:store.list() });
  });
  r.post('/search',express.json({limit:'2kb'}),async(req,res)=>{
    const text=req.body?.text;
    if (typeof text!=='string'||text.trim().length<2||text.length>150)
      return res.status(400).json({error:'Enter 2 to 150 characters.'});
    res.json({ids:await store.search(text.trim())});
  });
  r.post('/deposit',express.raw({ type:'application/octet-stream',limit,inflate:false }),async(req,res)=>{
    let name;
    try { name=decodeURIComponent(req.get('X-File-Name')||'').normalize('NFC'); } catch { name=''; }
    if (!name || !accepts(name,req.body)) return res.status(415).json({error:'Unsupported, empty or mismatched file. Check its format and name.'});
    const result=await store.receive(name,req.body,req.operator.ref);
    res.status(result.duplicate?200:202).json(result);
    void wake();
  });
  r.post('/file/:id',express.json({limit:'8kb'}),async(req,res)=>{
    const row=await store.update(req.params.id,req.body,req.operator.ref);
    if (!row) return res.status(409).json({error:'The record changed or is invalid. Refresh before editing.'});
    res.json({row});
    void wake();
  });
  r.get('/file/:id',async(req,res)=>{
    const file=await store.download(req.params.id);
    if (!file) return res.sendStatus(404);
    res.attachment(file.name).type('application/octet-stream').send(file.bytes);
  });
  r.use((err,req,res,_next)=>{
    console.warn('Library operation unavailable',err.name,['Invalid task','Missing label','Busy','Version changed'].includes(err.message)?err.message:'');
    if (err.status===413) return res.status(413).json({error:'The file is too large.'});
    res.status(503).json({error:'Could not confirm the operation. Check Paperless before retrying.'});
  });
  return r;
}
module.exports={library,home,accepts,configured};
