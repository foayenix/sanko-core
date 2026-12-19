/* global document,window,confirm */
'use strict';
const $=id=>document.getElementById(id);
const letter=$('letter'), preview=$('preview');
let offset=0, token, busy=false;
function put(parent,tag,text,cls='') {
  const item=document.createElement(tag);
  item.className=cls;
  item.textContent=text;
  parent.append(item);
  return item;
}
async function request(action,body={}) {
  const response=await fetch(action,{method:'POST',headers:{'Content-Type':'application/json','X-Sanko-Admin':'1'},
    body:JSON.stringify(body),cache:'no-store',redirect:'error'});
  const data=await response.json();
  if (!response.ok) throw Error(data.error || 'Check your private sign-in.');
  return data;
}
function notify(text) { $('notice').textContent=text; }
function lock(value) {
  busy=value;
  for (const button of document.querySelectorAll('button')) button.disabled=value;
}
function discard() {return !$('reply')?.value.trim() || confirm('Discard the current reply?');}
async function list(start) {
  if (busy || !discard()) return;
  lock(true);
  const box=$('messages');
  box.textContent='Opening mailbox…';
  $('older').hidden=$('newer').hidden=true;
  $('count').textContent='';
  if ($('reply')) letter.textContent='Choose a message.';
  notify('');
  try {
    const data=await request('list',{offset:start});
    offset=start;
    box.replaceChildren();
    $('count').textContent=data.messages.length+' shown';
    for (const row of data.messages) {
      const button=put(box,'button','');
      put(button,'small',row.sender || 'Unknown sender');
      put(button,'strong',row.subject || '(No subject)');
      put(button,'small',row.from.join(', ')+' · '+row.date);
      button.onclick=()=>openLetter(row.key,button);
    }
    if (!data.messages.length) put(box,'p','No matching mail on this page.');
    if (data.hidden) put(box,'p','Some messages could not be matched. Check webmail.','hint');
    $('older').hidden=!data.more;
    $('newer').hidden=!offset;
  } catch(error) { box.textContent=error.message; }
  finally { lock(false); }
}
async function openLetter(key,button) {
  if (busy || !discard()) return;
  lock(true);
  letter.textContent='Opening message…';
  notify('');
  try {
    const row=await request('read',{key});
    document.querySelector('[aria-current]')?.removeAttribute('aria-current');
    button.setAttribute('aria-current','true');
    letter.replaceChildren();
    put(letter,'div',row.from.join(', '),'kicker');
    put(letter,'h2',row.subject || '(No subject)');
    put(letter,'strong',row.sender || 'Unknown sender');
    put(letter,'small',row.date);
    put(letter,'div',row.text || 'Open webmail to view this message.','body');
    if (row.attachments || row.truncated) put(letter,'p','Open webmail for attachments and full content.','hint');
    if (!row.to || row.truncated || !row.text) return notify('Use webmail to review this message before replying.');
    if (row.to!==row.sender) put(letter,'strong','Check the reply address. It differs from the sender.','error');
    const select=put(put(letter,'label','Reply from'),'select','');
    for (const from of row.from) put(select,'option',from).value=from;
    const reply=put(put(letter,'label','Reply to '+row.to),'textarea','');
    reply.id='reply';
    reply.maxLength=12000;
    reply.required=true;
    reply.autocomplete='off';
    put(letter,'button','Review reply','primary').onclick=async()=>{
      if (busy || !reply.reportValidity() || !reply.value.trim()) return;
      lock(true);
      reply.readOnly=true;
      select.disabled=true;
      notify('');
      try {
        const data=await request('review',{key,from:select.value,to:row.to,subject:row.subject,sender:row.sender,text:reply.value});
        token=data.token;
        const box=$('envelope');
        box.replaceChildren();
        put(box,'p','From · '+data.reply.from);
        put(box,'p','To · '+data.reply.to);
        put(box,'strong',data.reply.subject);
        put(box,'div',data.reply.text,'body');
        put(box,'p','This approval expires in five minutes.','hint');
        preview.showModal();
      } catch(error) { notify(error.message); }
      finally { reply.readOnly=false; select.disabled=false; lock(false); }
    };
  } catch(error) { letter.textContent=error.message; }
  finally { lock(false); $('reader').focus(); $('reader').scrollIntoView({block:'nearest'}); }
}
$('edit').onclick=()=>preview.close();
preview.onclose=()=>{
  const discarded=token;
  token=null;
  if (discarded) request('discard',{token:discarded}).catch(()=>notify('Preview disconnected. It expires automatically.'));
};
$('send').onclick=async()=>{
  if (busy || !token) return;
  lock(true);
  const approved=token;
  token=null;
  preview.close();
  $('reply').readOnly=true;
  notify('Sending…');
  try {
    const data=await request('send',{token:approved,confirm:true});
    $('reply').value='';
    notify(data.copyFailed?'Accepted by the mail server. The Sent copy failed.':'Reply accepted by your mail server.');
  } catch { notify('Send unconfirmed. Check webmail before trying again.'); }
  finally { $('reply').readOnly=false; lock(false); }
};
$('refresh').onclick=()=>list(0);
$('newer').onclick=()=>list(Math.max(0,offset-25));
$('older').onclick=()=>list(offset+25);
window.addEventListener('pageshow',event=>{ if (event.persisted) window.location.reload(); });
list(0);
