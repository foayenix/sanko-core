'use strict';

// Start a standalone owner library without initialising the WhatsApp or Vault services.
const fs=require('node:fs');
const path=require('node:path');
const { spawnSync }=require('node:child_process');
const { randomBytes }=require('node:crypto');
const { createInterface }=require('node:readline/promises');
const { Writable }=require('node:stream');
const express=require('express');
const { library, home, configured }=require('../src/library/router');
const { requireAuth }=require('../src/utils/basicAuth');
const { hashPassword }=require('../src/utils/adminAccounts');
const { setTimeout:wait }=require('node:timers/promises');
const composeFile=path.resolve(__dirname,'../ops/library.compose.yml');
const config=path.join(home,'compose.env');
const login=path.join(home,'account');
const local='http://127.0.0.1:7320';
const secret=()=>randomBytes(32).toString('hex');

function compose(args, capture=false) {
  return spawnSync('docker',['compose','--env-file',config,'-f',composeFile,...args],{
    stdio:capture?'pipe':'inherit', encoding:'utf8',
  });
}

// In a new, dedicated installation disable initial web signup and create a limited
// service identity. Never put its credential on the command line or in the web app.
const bootstrap=`
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from rest_framework.authtoken.models import Token
User=get_user_model()
if not User.objects.exists():
    User.objects.create_superuser(username="sanko-admin",password=None)
u,created=User.objects.get_or_create(username="sanko-custodian")
if created:
    u.set_unusable_password()
    u.save()
assert not u.is_superuser and not u.has_usable_password()
names=["add_document","view_document","change_document","view_tag","add_tag","view_paperlesstask"]
perms=Permission.objects.filter(content_type__app_label="documents",codename__in=names)
assert perms.count()==len(names)
u.user_permissions.set(perms)
print("CREDENTIAL="+Token.objects.get_or_create(user=u)[0].key)
`;

async function setup() {
  if (!fs.existsSync(config)) fs.writeFileSync(config,'LIBRARY_DB='+secret()+'\nLIBRARY_SECRET='+secret()+'\n',{flag:'wx',mode:0o600});
  if (compose(['up','-d']).status!==0) throw Error('Start Docker with Compose v2, then rerun npm run library.');
  console.log('Waiting for Paperless and its database…');
  for (let n=0;n<90;n++) {
    await wait(2000);
    try {
      const status=await fetch(local+'/api/',{redirect:'manual',signal:AbortSignal.timeout(2500)});
      if (status.status>=500) continue;
      await status.body?.cancel();
    } catch { continue; }
    const out=compose(['exec','-T','webserver','python3','manage.py','shell','-c',bootstrap],true);
    const token=out.stdout?.match(/^CREDENTIAL=([a-f0-9]{40})$/m)?.[1];
    if (out.status===0 && token) {
      process.env.SANKO_PAPERLESS_TOKEN=token;
      process.env.SANKO_PAPERLESS_URL=local;
      return;
    }
    throw Error('Cannot initialise the Paperless service account. Check the setup guide and local container versions.');
  }
  throw Error('Paperless is still unavailable. Check Docker and port 7320.');
}
async function owner() {
  if (process.env.ADMIN_ACCOUNTS && process.env.SANKO_OWNER_REF) return;
  if (!fs.existsSync(login)) {
    if (!process.stdin.isTTY) throw Error('First run requires an interactive terminal.');
    const rl=createInterface({ input:process.stdin,output:new Writable({write(_chunk,_encoding,cb){ cb(); }}),terminal:true });
    try {
      process.stdout.write('Create a separate local Library password (12+ characters, hidden): ');
      const pass=await rl.question('');
      process.stdout.write('\nRepeat password: ');
      const repeat=await rl.question('');
      console.log('');
      if (pass.length<12 || repeat!==pass) throw Error('Password too short or different. Try again.');
      fs.writeFileSync(login,'owner:OP-LIBRARY:'+hashPassword(pass),{flag:'wx',mode:0o600});
    } finally { rl.close(); }
  }
  process.env.ADMIN_ACCOUNTS=fs.readFileSync(login,'utf8').trim();
  process.env.SANKO_OWNER_REF='OP-LIBRARY';
  console.log('Local username: owner');
}
async function start() {
  process.umask(0o077);
  fs.mkdirSync(home,{recursive:true,mode:0o700});
  if (process.argv.includes('--stop')) {
    if (compose(['stop']).status!==0) throw Error('Could not stop the local containers.');
    return;
  }
  const port=Number(process.env.SANKO_LIBRARY_PORT||7319);
  if (!Number.isInteger(port)||port<1024||port>65535||port===7320) throw Error('Choose a valid Library port.');
  await owner();
  if (!process.env.SANKO_PAPERLESS_TOKEN) await setup();
  const store=configured();
  await store.check();
  const app=express();
  app.disable('x-powered-by');
  app.use((req,res,next)=>req.get('host')==='127.0.0.1:'+port?next():res.sendStatus(403));
  app.use('/fonts',express.static(path.resolve(__dirname,'../sanko-landing page/public/fonts')));
  app.use('/admin/library',library(requireAuth('Sanko Library'),store,true));
  app.get('/',(_req,res)=>res.redirect('/admin/library/'));
  app.listen(port,'127.0.0.1',()=>console.log('Open http://127.0.0.1:'+port+'/admin/library/'))
    .on('error',()=>{ console.error('Cannot use this port. Choose another with SANKO_LIBRARY_PORT.'); process.exitCode=1; });
}
start().catch(error=>{
  console.error(/^(Start Docker|First run|Password too|Cannot initialise|Paperless is still|Could not stop|Choose a valid)/.test(error.message)?
    error.message:'Library startup failed. Check your settings and Paperless connection. See docs/LIBRARY.md.');
  process.exitCode=1;
});
