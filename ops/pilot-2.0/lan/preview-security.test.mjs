import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { BlockList } from 'node:net';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { jvmEnvironment, permittedPeer } from './boundary.mjs';

test('only a complete IPv4 address on the chosen subnet, including mapped sockets', () => {
  const peers = new BlockList();
  peers.addSubnet('192.168.1.64', 26);
  for (const peer of ['192.168.1.65','::ffff:192.168.1.120','::FFFF:192.168.1.65']) {
    assert.equal(permittedPeer(peer, peers), true);
  }
  for (const peer of ['192.168.1.130','::ffff:192.168.1.63','::1','1::ffff:192.168.1.65',undefined,'']) {
    assert.equal(permittedPeer(peer, peers), false);
  }
});

test('JAVA_HOME is forwarded only if supplied and arbitrary environment secrets stay out', () => {
  const env = jvmEnvironment({JAVA_HOME:'/jdk 21', HOME:'/local', EXAMPLE_SECRET:'never'});
  assert.equal(env.JAVA_HOME, '/jdk 21');
  assert.ok(!('EXAMPLE_SECRET' in env));
  assert.ok(!('JAVA_HOME' in jvmEnvironment({})));
});

test('item and phone JVM environment never receives Jev configuration or credentials', () => {
  const env = jvmEnvironment({PATH:'/bin', HOME:'/private',
    AETHERION_JEV_CONFIG:'/private/test-only/jev.json', AETHERION_JEV_ENABLED:'1',
    AETHERION_JEV_MODEL:'untrusted-model', AETHERION_JEV_KEY_FILE:'/private/ignored.key',
    AETHERION_JEV_KEY:'synthetic-jev-key-must-not-pass', TYPESAFE_API_KEY:'synthetic-provider-key-must-not-pass'});
  assert.deepEqual(env, {PATH:'/bin', HOME:'/private', LANG:'C.UTF-8', JAVA_OPTS:'-Xmx192m'});
});

test('verified extraction is reused and modified jars or the wrong ZIP are refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'p2-distribution-'));
  const zip = join(dir, 'sample.zip');
  const name = 'server-app-2.0.0-dev/lib/test.jar';
  execFileSync('python3', ['-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1],"w").writestr(sys.argv[2],"verified")', zip, name]);
  const checksum = createHash('sha256').update(readFileSync(zip)).digest('hex');
  const prepare = sha => execFileSync('python3', ['-B', fileURLToPath(new URL('./distribution.py',import.meta.url)),zip,dir,sha],{stdio:'pipe'});
  assert.throws(() => prepare('0'.repeat(64)));
  prepare(checksum);
  prepare(checksum);
  assert.deepEqual(readdirSync(dir).sort(), ['distribution','sample.zip']);
  writeFileSync(join(dir,'distribution',name), 'modified');
  assert.throws(() => prepare(checksum));
});

import { ItemAccess, browserCookie, freshSeat } from './access.mjs';
import { randomBytes } from 'node:crypto';
const identity=()=>browserCookie(freshSeat());
const input=(fields={},stateVersion=0)=>({operationId:randomBytes(16).toString('hex'),stateVersion,...fields});
function fixture(){
  const root=mkdtempSync(join(tmpdir(),'p2-access-'));
  const calls=[];
  const project=async(dir,role,create)=>{
    calls.push([dir,role,create]);
    const label = {name:role==='p1'?'privileged':'hidden',description:'description'};
    const view = {labels:{RU:label,EN:label},version:1};
    if (role==='p1') view.details={bright:20};
    return view;
  };
  return {make:()=>new ItemAccess(root,project),calls};
}
test('one direct link isolates saves, even across restart and replay',async()=>{
  assert.match(freshSeat(),/HttpOnly; SameSite=Lax/);
  assert.equal(browserCookie('aetherionEntry=p1'),null);
  const {make,calls}=fixture(),api=make(),owner=identity(),guest=identity();
  const op=input({item:'staff'});
  const [created,duplicate]=await Promise.all([api.request(owner,'create',op),api.request(owner,'create',op)]);
  assert.deepEqual(duplicate,created);
  assert.deepEqual(await api.request(owner,'create',op),created);
  assert.equal(calls.filter(([, ,create])=>create).length,1);
  const {session}=created;
  await assert.rejects(api.request(owner,'create',{...op,item:'key'}),{status:409});
  await assert.rejects(api.request(guest,'inspect',input({session},1)),{status:403});
  await assert.rejects(api.request(owner,'inspect',input({session},0)),{status:409});
  const request=input({session},1);
  await assert.rejects(api.request(guest,'watch',input()),{status:403});
  assert.deepEqual(await api.request(owner,'show',request),{shown:true});
  const guestView=await api.request(guest,'watch',input());
  assert.deepEqual(Object.keys(guestView).sort(),['labels','stateVersion']);
  assert.deepEqual(await api.request(guest,'list',input()),{sessions:[],canWatch:true});
  assert.equal(guestView.labels.RU.name,'hidden');
  await assert.rejects(api.request(guest,'inspect',{...request,role:'p1'}),{status:400});
  await assert.rejects(api.request(guest,'show',request),{status:403});
  const restarted=make();
  assert.deepEqual(await restarted.request(owner,'inspect',request),created);
  await assert.rejects(restarted.request(guest,'watch',input()),{status:403});
  assert.deepEqual(await api.request(owner,'hide',input({session},1)),{shown:false});
  await api.request(owner,'show',request);
  await assert.rejects(api.request(guest,'watch',input()),{status:403});
});
test('only the current owner may change a shared item, no identity by URL or manual credential',async()=>{
  const api=fixture().make(),owner=identity(),other=identity();
  assert.equal(browserCookie(freshSeat()+'; '+freshSeat()),null);
  await assert.rejects(api.request(owner,'create',input({item:'../data'})),{status:400});
  const first=await api.request(owner,'create',input({item:'key'}));
  const second=await api.request(other,'create',input({item:'pouch'}));
  await api.request(owner,'show',input({session:first.session},1));
  await assert.rejects(api.request(other,'show',input({session:second.session},1)),{status:409});
  await assert.rejects(api.request(other,'hide',input({session:first.session},1)),{status:403});
  await assert.rejects(api.request(other,'watch',input({session:first.session})),{status:400});
});

test('concurrent ready publication accepts only an identical completed version',async()=>{
  for(const [version,conflict] of [['1',false],['2',true],['',true],['01',true]]) {
    const root=mkdtempSync(join(tmpdir(),'p2-ready-'));
    const api=new ItemAccess(root,async dir=>{
      writeFileSync(join(dir,'ready'),version,{flag:'wx',mode:0o600});
      const label={name:'key',description:'key'};
      return {version:1,labels:{RU:label,EN:label}};
    });
    const owner=identity(), op=input({item:'key'});
    const create=api.request(owner,'create',op);
    if(conflict) await assert.rejects(create,{status:409});
    else {
      const result=await create;
      assert.equal(result.stateVersion,1);
      assert.equal((await api.request(owner,'list',input())).sessions.length,1);
    }
    assert.equal(readFileSync(join(root,readdirSync(root)[0],'ready'),'utf8'),version);
  }
});
