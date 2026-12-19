'use strict';

const { createHash } = require('node:crypto');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const limit = 25*1024*1024;

function paperless(base, token) {
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== '127.0.0.1' ||
    !url.port || url.href !== url.origin+'/' || !token) throw Error('Invalid local Paperless configuration');
  async function api(path, method='GET', body) {
    const headers = { Authorization:'Token '+token, Accept:'application/json; version=10' };
    if (body && !(body instanceof FormData)) {
      headers['Content-Type']='application/json';
      body=JSON.stringify(body);
    }
    const res = await fetch(url.origin+'/api/'+path,{ method, headers, body, signal:AbortSignal.timeout(45000), redirect:'error' });
    if (!res.ok) {
      const fieldErrors=await res.json().catch(()=>null);
      const fields=Object.keys(fieldErrors||{}).filter(k=>['name','color','match','document','matching_algorithm','tags','title','owner','detail','non_field_errors'].includes(k));
      const route=path.split('?')[0].replace(/[0-9]+/g,'id');
      console.warn('Library request failed',method,route,res.status,fields.join(','));
      throw Error('Paperless request failed');
    }
    if (!path.includes('/download/')) return res.json();
    const chunks=[];
    let size=0;
    for await (const chunk of res.body) {
      size+=chunk.length;
      if (size>limit) throw Error('Original too large');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  async function tag(label, create=true) {
    const name='Sanko · '+label;
    const response=await api('tags/?name__iexact='+encodeURIComponent(name)+'&page_size=100');
    const found=response.results.find(t=>t.name===name);
    if (!found&&!create) throw Error('Missing label');
    const x=found || await api('tags/','POST',{ name, color:'#423c91', match:'', matching_algorithm:0 });
    if (!Number.isSafeInteger(x.id)) throw Error('Missing label');
    return x.id;
  }
  async function original(row) {
    const bytes = await api('documents/'+row.doc+'/download/?original=true');
    if (digest(bytes)!==row.id) throw Error('Version changed');
    return bytes;
  }
  return {
    async check() { await api('tags/?page_size=1'); },
    async upload(name,bytes) {
      const data=new FormData();
      data.append('document',new Blob([bytes]),name);
      data.append('tags',String(await tag('Library')));
      const task=await api('documents/post_document/','POST',data);
      if (typeof task!=='string' || !/^[a-f0-9-]{36}$/i.test(task)) throw Error('Invalid task');
      return task;
    },
    async task(id) {
      const rows=await api('tasks/?task_id='+encodeURIComponent(id));
      const job=(rows.results || rows).find(item=>item.task_id===id);
      if (!job) return {};
      const status=job.status.toLowerCase();
      if (['failure','revoked'].includes(status)) return { failed:true };
      if (status!=='success') return {};
      const docs=job.related_document_ids;
      if (docs?.length!==1 || !Number.isSafeInteger(docs[0]) || docs[0]<=0) return { failed:true };
      return { doc:docs[0] };
    },
    async read(row) {
      const doc=await api('documents/'+row.doc+'/');
      if (doc.id!==row.doc || !Array.isArray(doc.tags) || !doc.tags.includes(await tag('Library',false)))
        throw Error('Unmanaged record');
      await original(row);
      return doc;
    },
    async search(text) {
      const ids=new Set();
      for (let page=1; ;page++) {
        const batch=await api('documents/?fields=id&ordering=id&page_size=100&page='+page+
          '&content__icontains='+encodeURIComponent(text));
        for (const item of batch.results) ids.add(item.id);
        if (!batch.next) return ids;
      }
    },
    async file(row, doc, shelf, title) {
      const assigned=await tag(shelf);
      const tags=[...new Set([...doc.tags.filter(id=>id!==row.label), assigned])];
      const saved=await api('documents/'+row.doc+'/','PATCH',{tags,title});
      if (saved.id!==row.doc || !saved.tags.includes(assigned)) throw Error('Filing was not confirmed');
      return { label:assigned, title:saved.title };
    },
    original,
  };
}
module.exports = { paperless, digest, limit };
