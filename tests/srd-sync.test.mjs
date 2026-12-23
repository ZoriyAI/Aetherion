import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import Database from 'better-sqlite3';
import { buildSqliteFromCanonical, enforceLicenseGate, fetchOpen5ePaginated, loadOpen5eBundle, parseCostToCp, syncSrd } from '../scripts/sync-srd-2024.mjs';
import { SrdCatalogService } from '../src/srd-catalog/catalog-service.ts';

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aetherion-srd-sync-test-'));
const document = { key:'srd-2024', name:'System Reference Document 5.2', licenses:[{key:'cc-by-40',name:'Creative Commons Attribution 4.0'}], publisher:{key:'wizards-of-the-coast',name:'Wizards of the Coast'}, permalink:'https://dnd.wizards.com/resources/systems-reference-document' };
const base = (key, name) => ({ key:`srd-2024_${key}`, name, document:{key:'srd-2024'} });
function fixture() {
  const weapon = { ...base('test-blade','Test Blade'), damage_dice:'1d6', damage_type:{key:'slashing'}, distance_unit:'feet', range:0,long_range:0,is_simple:true,
    properties:[{property:{name:'Nick',type:'Mastery',desc:'Fixture mastery description.'},detail:null}] };
  const armor = { ...base('test-armor','Test Armor'),category:'light',ac_base:11,ac_add_dexmod:true,ac_cap_dexmod:null,strength_score_required:null,grants_stealth_disadvantage:false };
  const item = (key,name,extra={}) => ({...base(key,name),category:{key:'adventuring-gear'},weapon:null,armor:null,desc:'Fixture equipment description.',cost:'2.50',weight:'1.000',weight_unit:'lb',...extra});
  return {
    items:[item('test-blade','Test Blade',{weapon:{key:weapon.key}}),item('test-armor','Test Armor',{armor:{key:armor.key}}),item('test-rope','Test Rope'),item('second-rope','Second Rope')],
    weapons:[weapon],armor:[armor],magicitems:[{...item('blade+1','Blade +1'),category:{key:'weapon'},rarity:{key:'very-rare'},requires_attunement:true,attunement_detail:'Fixture attunement.'}],
    spells:[{...base('test-spell','Test Spell'),level:1,school:{key:'evocation'},casting_time:'action',range_text:'30 feet',verbal:true,somatic:false,material:false,material_specified:null,ritual:false,concentration:false,duration:'instantaneous',classes:[{key:'srd-2024_wizard'}],desc:'Fixture spell description.',higher_level:''}],
    creatures:[{...base('test-creature','Test Creature'),size:{key:'small'},type:{key:'beast'},alignment:'unaligned',challenge_rating:0.25,experience_points:50,armor_class:12,hit_points:8,hit_dice:'2d6 + 1',speed:{unit:'feet',walk:30,hover:false},ability_scores:{strength:10,dexterity:12,constitution:11,intelligence:3,wisdom:12,charisma:6},environments:[],resistances_and_immunities:{damage_resistances:[],damage_immunities:[],condition_immunities:[]},languages:{as_string:''},darkvision_range:30,actions:[{name:'Bite',desc:'Fixture bite.',action_type:'ACTION'},{name:'Move',desc:'Fixture bonus move.',action_type:'BONUS_ACTION'},{name:'Retreat',desc:'Fixture reaction.',action_type:'REACTION'},{name:'Legend',desc:'Fixture legendary action.',action_type:'LEGENDARY_ACTION'}]}],
    conditions:[{key:'test-condition',name:'Test Condition',document:'core',descriptions:[{document:'srd-2014',desc:'Excluded old edition.'},{document:'srd-2024',desc:'Fixture condition.'}]}],
    damagetypes:[{key:'test-damage',name:'Test Damage',document:'core',descriptions:[{document:'srd-2024',desc:'Fixture damage description.'}]}],
    weaponproperties:[{...base('nick-wp','Nick'),document:'srd-2024',type:'Mastery',desc:'Fixture mastery description.'}],
  };
}
async function provider(t) {
  const state = { data:fixture(), document:structuredClone(document), fail:null, unsafeNext:false, duplicate:false, malformed:false };
  const requests = [];
  const server = http.createServer((request,response) => {
    const url = new URL(request.url, 'http://localhost'); requests.push(url.pathname + url.search);
    response.setHeader('Content-Type','application/json');
    if (url.pathname === '/v2/documents/srd-2024/') { response.end(JSON.stringify(state.document)); return; }
    const endpoint = url.pathname.split('/')[2];
    if (state.fail === endpoint) { response.statusCode = 503; response.end('{}'); return; }
    const rows = state.data[endpoint];
    if (!rows) { response.statusCode = 404; response.end('{}'); return; }
    const page = Number(url.searchParams.get('page') ?? 1), start = (page-1)*2;
    const next = start+2 < rows.length ? `/v2/${endpoint}/?${new URLSearchParams({...Object.fromEntries(url.searchParams),page:String(page+1)})}` : null;
    response.end(JSON.stringify({count:rows.length,results:state.malformed ? null : state.duplicate && page>1 ? rows.slice(0,2) : rows.slice(start,start+2),next:state.unsafeNext ? 'https://untrusted.invalid/v2/items/?page=2' : next}));
  });
  await new Promise((resolve) => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { state, requests, baseUrl:`http://127.0.0.1:${server.address().port}/v2/` };
}
function withDb(filename, action) {
  const db=new Database(filename,{readonly:true,fileMustExist:true}); try {return action(db);} finally {db.close();}
}
const overlay={locale:'ru-RU',entries:{'test-blade':{name:'Тестовый клинок'}}};

test('currency: unknown stays null, exact denominations and safe integers; never round into free/underpriced stock', () => {
  for (const [raw,expected] of [['15 gp',1500],['5 sp',50],['2 ep',100],['1 pp',1000],['1 cp',1],['0.01 gp',1],['0.1 sp',1],['0 cp',0],[20,20],[null,null],[undefined,null],['',null]]) assert.equal(parseCostToCp(raw),expected);
  for (const raw of ['n/a','15','-1 gp','1,000 gp','0.1 cp','0.001 gp','9007199254740992 cp',-1,0.4,Infinity,{}]) assert.throws(() => parseCostToCp(raw));
});

test('license gate: canonical API compatibility; remote document detail evidence is mandatory', () => {
  const records=[{slug:'ok',sourceDocument:'srd-5.2.1',license:'CC-BY-4.0'},{slug:'bad',sourceDocument:'third-party',license:'CC-BY-4.0'}];
  assert.equal(enforceLicenseGate(records).accepted.length,1);
  assert.equal(enforceLicenseGate([{key:'x',document:{key:'srd-2024'},license:'CC-BY-4.0'}]).accepted.length,0);
  assert.equal(enforceLicenseGate([{key:'x',document:{key:'srd-2024'}}],{'srd-2024':document}).accepted.length,1);
  assert.equal(enforceLicenseGate([{key:'x',document:{key:'third-party'},sourceDocument:'srd-2024',license:'CC-BY-4.0'}],{'srd-2024':document}).accepted.length,0);
  assert.equal(enforceLicenseGate([{key:'x',document:{key:'srd-2024'}}],{'srd-2024':{...document,licenses:[{key:'ogl'}]}}).rejected.length,1);
});

test('pagination: relative pages, explicit scope, complete counts, duplicate detection and host boundary', async (t) => {
  const p=await provider(t);
  const rows=await fetchOpen5ePaginated('items',{baseUrl:p.baseUrl});
  assert.equal(rows.length,4); assert.ok(p.requests.some((request)=>request.includes('page=2')));
  p.state.unsafeNext=true;
  await assert.rejects(fetchOpen5ePaginated('items',{baseUrl:p.baseUrl}),/Unsafe Open5e/);
  p.state.unsafeNext=false;p.state.duplicate=true;
  await assert.rejects(fetchOpen5ePaginated('items',{baseUrl:p.baseUrl}),/Duplicate/);
  p.state.duplicate=false;p.state.malformed=true;
  await assert.rejects(fetchOpen5ePaginated('items',{baseUrl:p.baseUrl}),/Invalid Open5e page/);
});

test('provider mapper uses real v2 shape, item economics, version, license provenance, typed creature actions and description licenses', async (t) => {
  const p=await provider(t), result=await loadOpen5eBundle({baseUrl:p.baseUrl});
  assert.equal(result.sourceVersion,'5.2');
  assert.equal(result.bundle.weapons[0].costCp,250);
  p.state.data.items.find((item)=>item.key==='srd-2024_test-rope').cost='0.00';
  const noPrice=await loadOpen5eBundle({baseUrl:p.baseUrl});
  assert.equal(noPrice.bundle.gear.find((item)=>item.slug==='test-rope').costCp,null);
  assert.equal(result.bundle.weapons[0].provenance.item.key,'srd-2024_test-blade');
  assert.equal(result.bundle.magicItems[0].slug,'blade-plus-1');
  assert.equal(result.bundle.magicItems[0].rarity,'very_rare');
  assert.equal(result.bundle.armor[0].donTime,null);
  assert.equal(result.bundle.monsters[0].environments,null);
  assert.deepEqual(result.bundle.monsters[0].speeds,{walk:30});
  assert.equal(result.bundle.monsters[0].bonusActions[0].name,'Move');
  assert.equal(result.bundle.monsters[0].reactions[0].name,'Retreat');
  assert.equal(result.bundle.monsters[0].provenance.upstream.actions.length,4);
  assert.ok(!JSON.stringify(result.bundle.taxonomies).includes('Excluded old edition'));
  p.state.document.licenses=[{key:'ogl'}];
  await assert.rejects(loadOpen5eBundle({baseUrl:p.baseUrl}),/Document license gate/);
});

test('full/diff: stable canonical hash, unchanged physical rows, changed/retired/reactivated records, retained snapshots and failure preservation', async (t) => {
  const p=await provider(t), outDir=temporary();
  const firstInput=await loadOpen5eBundle({baseUrl:p.baseUrl});
  const first=buildSqliteFromCanonical({outDir,sourceMode:'open5e-v2',...firstInput,localeRu:overlay});
  assert.ok(fs.lstatSync(first.dbPath).isSymbolicLink());
  const firstBytes=fs.readFileSync(first.snapshotPath);
  const original=withDb(first.dbPath,db=>db.prepare("SELECT rowid,* FROM catalog_sync_rows WHERE entity_type='weapon'").get());
  const shuffled=Object.fromEntries(Object.entries(firstInput.bundle).reverse().map(([key,rows])=>[key,rows.toReversed()]));
  const second=buildSqliteFromCanonical({outDir,sourceMode:'open5e-v2',...firstInput,bundle:shuffled,localeRu:overlay,mode:'diff'});
  assert.equal(second.manifest.snapshotSha256,first.manifest.snapshotSha256);
  assert.equal(second.changes.changed,0);assert.equal(second.changes.inserted,0);assert.equal(second.changes.unchanged,first.changes.inserted);
  assert.deepEqual(withDb(second.dbPath,db=>db.prepare("SELECT rowid,* FROM catalog_sync_rows WHERE entity_type='weapon'").get()),original);
  assert.deepEqual(fs.readFileSync(first.snapshotPath),firstBytes);
  const changed=structuredClone(firstInput.bundle);changed.gear[0].costCp=800;changed.gear.pop();
  const third=buildSqliteFromCanonical({outDir,sourceMode:'open5e-v2',...firstInput,bundle:changed,localeRu:overlay,mode:'diff'});
  assert.equal(third.changes.changed,1);assert.equal(third.changes.retired,1);
  assert.equal(withDb(third.dbPath,db=>db.prepare("SELECT count(*) n FROM items WHERE active=0").get().n),1);
  assert.equal(withDb(third.dbPath,db=>db.prepare("SELECT count(*) n FROM catalog_fts WHERE entity_type='gear'").get().n),2);
  const service=new SrdCatalogService(third.dbPath);
  try { service.assertCatalogIntegrity(); assert.equal(service.getItemBySlug(firstInput.bundle.gear[1].slug),null); } finally {service.close();}
  const before=fs.readlinkSync(third.dbPath), bytes=fs.readFileSync(third.dbPath), bad=structuredClone(changed);bad.weapons[0].costCp=-2;
  assert.throws(()=>buildSqliteFromCanonical({outDir,sourceMode:'open5e-v2',...firstInput,bundle:bad,localeRu:overlay}),/greater than|Too small/);
  assert.equal(fs.readlinkSync(third.dbPath),before);assert.deepEqual(fs.readFileSync(third.dbPath),bytes);
  p.state.fail='spells';
  await assert.rejects(syncSrd({source:'open5e-v2',outDir,baseUrl:p.baseUrl}),/HTTP 503/);
  assert.equal(fs.readlinkSync(third.dbPath),before);assert.deepEqual(fs.readFileSync(third.dbPath),bytes);
  const fourth=buildSqliteFromCanonical({outDir,sourceMode:'open5e-v2',...firstInput,localeRu:overlay,mode:'diff'});
  assert.equal(fourth.changes.reactivated,1);
  const aliases={locale:'ru-RU',entries:{'test-blade':{name:'Тестовый клинок',aliases:['Пробное лезвие']}}};
  const fifth=buildSqliteFromCanonical({outDir,sourceMode:'open5e-v2',...firstInput,localeRu:aliases,mode:'diff'});
  assert.equal(fifth.changes.changed,1);
  assert.equal(fifth.manifest.snapshotSha256,fourth.manifest.snapshotSha256);
  assert.match(withDb(fifth.dbPath,db=>db.prepare("SELECT keywords FROM catalog_fts WHERE entity_type='weapon'").get().keywords),/Пробное лезвие/);
});

test('offline seed: CLI-independent sync, catalog readback, Russian overlay and a no-change repeat', async () => {
  const outDir=temporary(), first=await syncSrd({source:'seed',outDir});
  const service=new SrdCatalogService(first.dbPath);
  try {
    assert.equal(service.assertCatalogIntegrity().license,'CC-BY-4.0');
    assert.equal(service.getItemBySlug('longsword','ru-RU').displayName,'Длинный меч');
    assert.equal(service.getItemBySlug('shield').data.donTime,'1 Utilize Action');
  } finally {service.close();}
  const second=await syncSrd({source:'seed',mode:'diff',outDir});
  assert.equal(second.changes.changed,0);assert.equal(second.changes.inserted,0);assert.equal(second.manifest.snapshotSha256,first.manifest.snapshotSha256);
});
