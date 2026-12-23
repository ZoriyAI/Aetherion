import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {nativeTestDb} from './support/native-test-db.ts';
import {toNativeEquipment,type NativeEquipmentValue} from '../src/srd-adapter/equipment.ts';
import {CHARACTER_ARMOR,CHARACTER_WEAPONS} from '../src/character-equipment.ts';

const meta={sourceDocument:'srd-5.2.1',license:'CC-BY-4.0',srdVersion:'5.2.1'};
const weapon=(overrides:Record<string,unknown>={})=>({...meta,slug:'test-blade',kind:'weapon',nameEn:'Test Blade',category:'martial_melee',damageDice:'1d8',damageType:'slashing',mastery:'sap',properties:[],rangeNormalFt:null,rangeLongFt:null,versatileDice:null,costCp:1500,weightLb:3,...overrides});
const armor=(overrides:Record<string,unknown>={})=>({...meta,slug:'leather-armor',kind:'armor',nameEn:'Leather Armor',category:'light',baseAc:11,isBonusAc:false,addsDexMod:true,dexModCap:null,strMinimum:null,stealthDisadvantage:false,donTime:'1 minute',doffTime:'1 minute',costCp:1000,weightLb:10,...overrides});
const gear=(overrides:Record<string,unknown>={})=>({...meta,slug:'test-rope',kind:'gear',nameEn:'Test Rope',category:'adventuring_gear',descriptionEn:'A synthetic reference item.',costCp:100,weightLb:2,...overrides});
const accepted=(record:unknown):NativeEquipmentValue=>{
 const result=toNativeEquipment(record);assert.equal(result.status,'accepted',JSON.stringify(result));
 if(result.status!=='accepted')throw new Error('Expected admitted fixture');return result.value;
};

test('weapon projection preserves dice, exact English name, grip, mastery and melee/thrown attack separation',()=>{
 const sword=accepted(weapon({slug:'longsword',nameEn:'Longsword',properties:['versatile'],versatileDice:'1d10',nameRu:'Длинный меч'}));
 assert.deepEqual(sword.weapon,{name:'Longsword',count:1,sides:8,ability:'str',range:5,longRange:5,type:'slashing',ranged:false,grip:'versatile',versatileSides:10,finesse:false,light:false,mastery:'sap',category:'martial'});
 assert.deepEqual(sword.market,{en:'Longsword',ru:'Длинный меч',cp:1500,lb:3,weapon:'longsword'});
 const dagger=accepted(weapon({slug:'dagger',nameEn:'Dagger',category:'simple_melee',damageDice:'1d4',damageType:'piercing',mastery:'nick',properties:['finesse','light','thrown'],rangeNormalFt:20,rangeLongFt:60}));
 assert.equal(dagger.weapon!.range,5);assert.equal(dagger.weapon!.longRange,5);assert.equal(dagger.weapon!.ability,'dex');
 assert.deepEqual(dagger.thrownRange,{range:20,longRange:60});
 const reach=accepted(weapon({properties:['reach']}));assert.equal(reach.weapon!.range,10);
 const bow=accepted(weapon({category:'martial_ranged',properties:['ammunition','heavy','two-handed'],rangeNormalFt:150,rangeLongFt:600}));
 assert.equal(bow.weapon!.range,150);assert.equal(bow.weapon!.longRange,600);assert.equal(bow.weapon!.ability,'dex');assert.equal(bow.weapon!.grip,'two');
});

test('fixed weapon damage has no die and cannot admit unsafe integer literals or incompatible profiles',()=>{
 const blowgun=weapon({slug:'blowgun',nameEn:'Blowgun',category:'martial_ranged',damageDice:'1',damageType:'piercing',mastery:'vex',properties:['ammunition','loading'],rangeNormalFt:25,rangeLongFt:100});
 const profile=accepted(blowgun).weapon!;
 assert.equal(profile.fixedDamage,1);
 assert.equal(profile.count,0,'Fixed damage rolls zero dice; this is a known absence of a roll');
 assert.equal(profile.sides,null,'A fixed-damage weapon has no die size, never a fabricated d0 or d1');
 assert.equal(profile.range,25);assert.equal(profile.longRange,100);
 for(const damageDice of ['0','-1','1.5','Infinity','NaN',String(Number.MAX_SAFE_INTEGER+1),'9'.repeat(400)])
  assert.notEqual(toNativeEquipment({...blowgun,damageDice}).status,'accepted',damageDice);
 for(const change of [{versatileDice:'1d8'},{properties:['versatile']},{properties:['reach']}])
  assert.notEqual(toNativeEquipment({...blowgun,...change}).status,'accepted',JSON.stringify(change));
 assert.equal(toNativeEquipment(weapon({rangeNormalFt:20,rangeLongFt:60})).status,'rejected','A non-Thrown melee weapon must not discard contradictory ranged metadata');
});

test('all thirteen authored equipped weapon profiles retain real damage dice',()=>{
 const profiles=Object.entries(CHARACTER_WEAPONS);
 assert.equal(profiles.length,13);
 for(const [id,profile] of profiles){
  assert.ok(Number.isSafeInteger(profile.count)&&profile.count>0,id);
  assert.ok([4,6,8,10,12,20,100].includes(profile.sides),id);
  assert.equal(Object.hasOwn(profile,'fixedDamage'),false,id);
 }
});

test('armor aliases and native dex formulas preserve unknown timing; Shield requires exact Utilize Action semantics',()=>{
 const leather=accepted(armor());assert.equal(leather.id,'leather');assert.deepEqual(leather.armor,{training:'light',base:11,dexCap:null});
 const medium=accepted(armor({slug:'half-plate-armor',category:'medium',baseAc:15,dexModCap:2,donTime:null,doffTime:null}));
 assert.equal(medium.id,'half-plate');assert.deepEqual(medium.armor,{training:'medium',base:15,dexCap:2});assert.equal(medium.donTime,null);
 const plate=accepted(armor({slug:'plate-armor',category:'heavy',baseAc:18,addsDexMod:false}));assert.equal(plate.id,'plate');assert.equal(plate.armor!.dexCap,0);
 assert.equal(accepted(armor({slug:'chain-mail',category:'heavy',addsDexMod:false,dexModCap:0})).armor!.dexCap,0);
 assert.equal(toNativeEquipment(armor({slug:'chain-mail',category:'heavy',addsDexMod:false,dexModCap:2})).status,'rejected');
 const shield=armor({slug:'shield',nameEn:'Shield',category:'shield',baseAc:2,isBonusAc:true,addsDexMod:false,donTime:'1 Utilize Action',doffTime:'1 Utilize Action'});
 assert.deepEqual(accepted(shield).shield,{bonusAc:2,donTime:'1 Utilize Action',doffTime:'1 Utilize Action'});
 assert.equal(accepted(shield).market!.armor,undefined);
 for(const patch of [{donTime:'1 Action'},{doffTime:'1 minute'},{donTime:null}])assert.equal(toNativeEquipment({...shield,...patch}).status,'reference');
 assert.equal(toNativeEquipment({...shield,nameEn:'Tower Shield'}).status,'rejected');
 assert.equal(toNativeEquipment(armor({category:'medium',dexModCap:null})).status,'rejected');
 assert.equal(toNativeEquipment(armor({slug:'unknown-armor'})).status,'reference');
});

test('market admits exact positive copper prices, nullable weight and explicit translations without creating free stock',()=>{
 const pearl=accepted(gear({slug:'pearl',nameEn:'Pearl worth 100 GP',costCp:10000,weightLb:null}));
 assert.deepEqual(pearl.market,{en:'Pearl worth 100 GP',ru:null,cp:10000,lb:null});
 assert.equal(accepted(gear({nameRu:'Test Rope'})).market!.ru,null);
 assert.equal(accepted(gear({costCp:1,weightLb:0,nameRu:'Верёвка'})).market!.lb,0);
 for(const costCp of [null,0]){
  assert.equal(toNativeEquipment(gear({costCp})).status,'reference');
  const profile=accepted(weapon({costCp}));assert.equal(profile.market,undefined);assert.ok(profile.marketIssues!.length>0);
 }
 for(const costCp of [-1,0.5,Infinity,Number.MAX_SAFE_INTEGER+1,'1500'])assert.equal(toNativeEquipment(gear({costCp})).status,'rejected');
});

test('malformed or unsupported features fail with short codes and never mutate normalized input',()=>{
 const cases=[
  weapon({damageDice:'1d3'}),weapon({damageDice:'1d6 + 2'}),weapon({damageDice:'1d6kh1'}),
  weapon({properties:['versatile'],versatileDice:null}),weapon({properties:['two-handed','versatile'],versatileDice:'1d10'}),
  weapon({category:'simple_ranged',rangeNormalFt:null,rangeLongFt:null}),weapon({category:'simple_ranged',rangeNormalFt:60,rangeLongFt:20}),
  weapon({properties:['unknown-property']}),weapon({properties:['light','light']}),weapon({license:'OGL-1.0a'}),weapon({mastery:'unknown'}),
  armor({isBonusAc:true}),gear({nameRu:5}),null,[],{kind:'spell'},
 ];
 for(const record of cases){
  const before=structuredClone(record),result=toNativeEquipment(record);
  assert.notEqual(result.status,'accepted',JSON.stringify(record));assert.deepEqual(record,before);
  if(result.status!=='accepted')for(const issue of result.issues)assert.match(issue,/^[A-Z][A-Z0-9_]{2,60}$/);
 }
});

test('real normalized SQLite equipment converts safely and overlaps current native profiles exactly',()=>{
 const filename=nativeTestDb();
 const db=new Database(filename,{readonly:true,fileMustExist:true});
 try{
  const rows=db.prepare("SELECT payload_json,name_ru FROM items WHERE active=1 AND kind IN ('weapon','armor','gear')").all() as Array<{payload_json:string;name_ru:string}>;
  assert.ok(rows.length>0);
  let admitted=0;
  for(const row of rows){
   const source=JSON.parse(row.payload_json),result=toNativeEquipment({...source,nameRu:row.name_ru});
   assert.notEqual(result.status,'rejected',`${source.slug}: ${JSON.stringify(result)}`);
   if(result.status!=='accepted')continue;admitted++;
   if(result.value.market){assert.equal(result.value.market.cp,source.costCp);assert.equal(result.value.market.lb,source.weightLb);assert.equal(result.value.market.en,source.nameEn);}
   const expectedWeapon=CHARACTER_WEAPONS[result.value.id as keyof typeof CHARACTER_WEAPONS];
   if(result.value.weapon&&expectedWeapon){
    const actual=result.value.weapon;
    for(const key of ['name','count','sides','ability','range','longRange','type','ranged','grip','mastery','category'] as const)assert.equal(actual[key],expectedWeapon[key],`${source.slug}.${key}`);
    assert.equal(actual.finesse,!!expectedWeapon.finesse);assert.equal(actual.light,!!expectedWeapon.light);assert.equal(actual.versatileSides,expectedWeapon.versatileSides);
   }
   const expectedArmor=CHARACTER_ARMOR[result.value.id as keyof typeof CHARACTER_ARMOR];
   if(result.value.armor&&expectedArmor)assert.deepEqual(result.value.armor,expectedArmor,source.slug);
  }
  assert.ok(admitted>0);
  assert.equal(db.pragma('query_only',{simple:true}),0);
 }finally{db.close();}
});
