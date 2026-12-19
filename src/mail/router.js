'use strict';
const express = require('express');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const { isOwner } = require('../utils/isOwner');
const { env } = require('../utils/env');

const identities = ['felix@sanko.africa','hello@sanko.africa'];
const address = /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const key = /^\d{1,10}-\d{1,10}$/;
const clean = value => String(value || '').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim();
const supported = value => typeof value === 'string' && value.length <= 254 && address.test(value);
function connector() {
  if (env('SANKO_MAIL_ENABLED') !== 'true') return null;
  const settings = {
    IMAP:env('SANKO_MAIL_IMAP_HOST'), SMTP:env('SANKO_MAIL_SMTP_HOST'),
    USER:env('SANKO_MAIL_USER'), PASSWORD:env('SANKO_MAIL_PASSWORD'), SENT:env('SANKO_MAIL_SENT_FOLDER',''),
  };
  if (!settings.PASSWORD || !identities.includes(settings.USER) ||
      ![settings.IMAP,settings.SMTP].every(h=>h && /^[a-z0-9.-]+$/i.test(h)) ||
      !/^[a-z0-9 ._/-]*$/i.test(settings.SENT)) return null;
  return request => new Promise((resolve,reject)=>{
    const proc = execFile('python3',['-I','-B',join(__dirname,'mailbox.py')],
      {env:{PATH:process.env.PATH,...settings},timeout:35000,maxBuffer:2*1024*1024},
      (error,output)=>{
        if (!error) {
          try { return resolve(JSON.parse(output)); } catch { /* fail closed */ }
        }
        reject(new Error('Mail service unavailable'));
      });
    proc.stdin.on('error',()=>reject(new Error('Mail service unavailable')));
    proc.stdin.end(JSON.stringify(request));
  });
}
function summary(row) {
  const from = identities.filter(a=>row.delivered.some(d=>d.toLowerCase()===a));
  return {key:row.key,from,sender:clean(row.sender),date:clean(row.date),subject:clean(row.subject)};
}
function mail(auth, transport=connector()) {
  const router=express.Router();
  const assets=join(__dirname,'../../sanko-landing page/public/control-assets');
  const drafts=new Map();
  router.use(auth,(req,res,next)=>{
    res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    if (!isOwner(req.operator)) return res.sendStatus(403);
    if (req.method==='POST' && (req.get('X-Sanko-Admin')!=='1' ||
      (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site')!=='same-origin'))) return res.sendStatus(403);
    next();
  });
  router.get('/',(req,res)=>req.originalUrl.split('?')[0].endsWith('/') ?
    res.sendFile(join(__dirname,'index.html')) : res.redirect('/admin/mail/'));
  for (const file of ['room.css','theme.js','mail.css','inbox.js']) {
    router.get('/'+file,(_req,res)=>res.sendFile(join(file.startsWith('room')||file.startsWith('theme')?assets:__dirname,file)));
  }
  router.post('/:action',express.json({limit:'64kb'}),async(req,res)=>{
    if (!transport) return res.status(503).json({error:'Connect a dedicated Sanko mailbox on your private server to activate the inbox.'});
    const { action }=req.params, input=req.body || {};
    const fail = (message='Check this message and try again.')=>res.status(400).json({error:message});
    try {
      if (action==='list') {
        const offset=input.offset ?? 0;
        if (!Number.isSafeInteger(offset) || offset<0) return fail();
        const {messages,more,omitted}=await transport({action,offset});
        const rows=messages.map(summary).filter(row=>row.from.length);
        return res.json({messages:rows,more,hidden:omitted+messages.length-rows.length});
      }
      if (action==='discard') {
        const draft=drafts.get(input.token);
        if (draft?.owner===req.operator.ref) drafts.delete(input.token);
        return res.json({ok:true});
      }
      if (action==='send') {
        const draft=drafts.get(input.token);
        if (!draft || draft.owner!==req.operator.ref || draft.expires<=Date.now() ||
            input.confirm!==true || Object.keys(input).length!==2) return fail('Review your reply again before sending.');
        // Consume synchronously before I/O. Never retry an uncertain SMTP delivery.
        drafts.delete(input.token);
        const result=await transport({action,reply:draft.reply});
        if (!result.accepted) throw new Error('Unconfirmed');
        return res.json({accepted:true,copyFailed:Boolean(result.copyFailed)});
      }
      if (!['read','review'].includes(action) || typeof input.key!=='string'|| !key.test(input.key)) return fail();
      const row=await transport({action:'read',key:input.key});
      const meta=summary(row);
      if (row.key!==input.key || !meta.from.length) return fail();
      const to=supported(row.recipient) && supported(row.sender) ? row.recipient : null;
      if (action==='read') return res.json({...meta,to,text:row.text,truncated:row.truncated,attachments:row.attachments});
      if (!to || !meta.from.includes(input.from) || typeof input.text!=='string' ||
          !input.text.trim() || input.text.length>12000 || input.text.includes('\0') ||
          input.to!==to || input.subject!==meta.subject || input.sender!==meta.sender) return fail('Reopen the message and check the addresses.');
      const parent=/^<[^<>\s\p{Cc}\p{Cf}]+@[^<>\s\p{Cc}\p{Cf}]+>$/u.test(row.messageId) ? row.messageId : null;
      const reply={from:input.from,to,subject:/^re:/i.test(meta.subject)?meta.subject:'Re: '+meta.subject,
        text:input.text.trim(),parent};
      const token=randomUUID();
      // Only the most recent preview for this message remains valid.
      for (const [id,item] of drafts) if (item.key===row.key) drafts.delete(id);
      if (drafts.size>=30) return fail('Too many open replies. Wait five minutes.');
      drafts.set(token,{reply,key:row.key,owner:req.operator.ref,expires:Date.now()+300000});
      setTimeout(()=>drafts.delete(token),300000).unref();
      return res.json({token,reply});
    } catch {
      return res.status(502).json({error:action==='send' ?
        'Delivery uncertain. Check your provider before sending again.' :
        'Could not load this mail. Check the mailbox connection or open large messages in webmail.'});
    }
  });
  return router;
}
module.exports={mail};
