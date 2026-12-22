import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getAlignmentCode2024, computeAlignmentResonance2024, evaluateSocialDeed2024, resolveInfluenceWithTags2024 } from '../engine/social_alignment_factions_v12.ts';
import type { AlignmentAxes, DeedCategory, DeedInput, FactionProfile, InfluenceSkill, ReputationTag, SocialWorldState } from '../engine/social_alignment_factions_v12.ts';

// Match the JSON subprocess boundary: JSON has no distinct negative zero.
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const sourceHash = '18b7ed70248803247375fb4e78937a1468d9cd87bffb40a8ad107a6410af3a8b';
const axes = (moral: number, law: number): AlignmentAxes => ({ moral, law });
const alignments = [axes(60,60), axes(60,0), axes(60,-60), axes(0,60), axes(0,0), axes(0,-60), axes(-60,60), axes(-60,0), axes(-60,-60)];
const tags: ReputationTag[] = ['MERCIFUL','OATHKEEPER','REBEL','PRAGMATIST','RUTHLESS','SHADOW_BROKER','HERETIC','OATHBREAKER'];
const skills: InfluenceSkill[] = ['Persuasion','Intimidation','Deception','Performance','AnimalHandling'];
const categories: DeedCategory[] = ['RESCUE_OR_MERCY','CHARITY_OR_SACRIFICE','UPHOLD_LAW_OR_OATH','DEFIANCE_OR_LIBERATION','PRAGMATIC_DEAL','CRUELTY_OR_BETRAYAL','CRIME_OR_EXTORTION','DARK_PACT_OR_FORBIDDEN'];
const factions: FactionProfile[] = [{id:'target',alignment:axes(60,60),alliedFactionIds:['ally'],rivalFactionIds:['rival']},{id:'ally',alignment:axes(0,0),alliedFactionIds:[],rivalFactionIds:[]},{id:'rival',alignment:axes(-60,-60),alliedFactionIds:[],rivalFactionIds:['target']}];
const state = (moral=0, law=0, standing=0): SocialWorldState => ({playerAlignment:axes(moral,law),factionStandings:{target:standing,ally:standing,rival:standing},reputationTags:[],resolvedDeedIds:[],pendingConsequences:[]});
function python<T>(request: Record<string, unknown>): T {
 const result = spawnSync('python3', ['-IB', fileURLToPath(new URL('../scripts/social-parity12.py', import.meta.url))], {input:JSON.stringify(request),encoding:'utf8',maxBuffer:64*1024*1024,timeout:60000});
 assert.ifError(result.error);
 assert.equal(result.status,0,result.stderr);
 return JSON.parse(result.stdout) as T;
}

test('v12 social native TypeScript and isolated Python sources stay pinned', () => {
 assert.equal(createHash('sha256').update(readFileSync(new URL('../engine/social_alignment_factions_v12.ts',import.meta.url))).digest('hex'),sourceHash);
 assert.deepEqual(python({codes:[]}),{codes:[]});
});

test('v12 nine canonical alignments and inclusive +/-30 boundaries: 130 exact cases', () => {
 assert.deepEqual(alignments.map(getAlignmentCode2024),['LG','NG','CG','LN','N','CN','LE','NE','CE']);
 const values = [-100,-30.001,-30,-29.999,-1,0,1,29.999,30,30.001,100];
 const cases = [...alignments,...values.flatMap(m=>values.map(l=>axes(m,l)))];
 const actual = cases.map(getAlignmentCode2024);
 assert.equal(cases.length,130);
 assert.deepEqual(wire(actual),python<{codes:string[]}>({codes:cases}).codes);
});

test('v12 resonance symmetry, all alignment pairs and positive/negative half ties: 1287 exact cases', () => {
 const cases: [AlignmentAxes,AlignmentAxes][] = alignments.flatMap(a=>alignments.map(b=>[a,b] as [AlignmentAxes,AlignmentAxes]));
 for(let distance=0;distance<=200;distance++) for(const law of [0,10,30,100,150,200]) cases.push([axes(-100,-100),axes(-100+distance,-100+law)]);
 const actual = cases.map(([a,b])=>computeAlignmentResonance2024(a,b));
 cases.forEach(([a,b],i)=>assert.equal(actual[i],computeAlignmentResonance2024(b,a)));
 assert.equal(computeAlignmentResonance2024(axes(0,0),axes(10,0)),94); // 93.5 -> 94
 assert.equal(computeAlignmentResonance2024(axes(-100,0),axes(70,0)),-10); // -10.5 -> -10
 assert.equal(cases.length,1287);
 assert.deepEqual(wire(actual),python<{resonances:number[]}>({resonances:cases}).resonances);
});

test('v12 all deeds, magnitudes/clamps, public/covert rivals, fractional negative ties and replay: 560 exact states plus replays', () => {
 const cases: [SocialWorldState,DeedInput,FactionProfile[]][]=[];
 for(const category of categories) for(const magnitude of [-5,0,1,1.5,2,3,7]) for(const isPublic of [false,true]) for(const initial of [state(),state(99,99,99),state(-99,-99,-99),state(-20.5,-20.5,-20.5),state(0,0,49)]) cases.push([initial,{deedId:`deed-${cases.length}`,category,targetFactionId:'target',magnitude,isPublic},factions]);
 const actual=cases.map(([initial,deed,profiles])=>{
  const before=structuredClone(initial);
  const first=evaluateSocialDeed2024(initial,deed,profiles);
  assert.deepEqual(initial,before,'input state must remain unchanged');
  const repeat=evaluateSocialDeed2024(first,deed,profiles);
  assert.deepEqual(repeat,first,'replay must be idempotent');
  if(!deed.isPublic) {assert.equal(first.factionStandings.ally,initial.factionStandings.ally);assert.equal(first.factionStandings.rival,initial.factionStandings.rival);}
  else if(first.factionStandings.target>=50) assert.ok(first.factionStandings.rival<=20);
  return [first,repeat];
 });
 assert.equal(cases.length,560);
 assert.deepEqual(wire(actual),python<{deeds:unknown[]}>({deeds:cases}).deeds);
 const publicDeed: DeedInput={deedId:'anchor',category:'RESCUE_OR_MERCY',targetFactionId:'target',magnitude:1,isPublic:true};
 assert.deepEqual(evaluateSocialDeed2024(state(),publicDeed,factions).factionStandings,{target:15,ally:4,rival:-8});
 const unknown={...publicDeed,targetFactionId:'unknown'};
 assert.deepEqual(evaluateSocialDeed2024(state(),unknown,factions),python<{deeds:SocialWorldState[][]}>({deeds:[[state(),unknown,factions]]}).deeds[0][0]);
});

test('v12 every skill and tag across nine alignments, three standings and cancellation: 14580 exact influence cases', () => {
 const tagSets: ReputationTag[][]=[[],...tags.map(tag=>[tag]),['RUTHLESS','MERCIFUL'],['OATHKEEPER','OATHBREAKER'],tags];
 const cases: [AlignmentAxes,ReputationTag[],AlignmentAxes,number,number,InfluenceSkill][]=[];
 for(const player of alignments) for(const npc of alignments) for(const skill of skills) for(const playerTags of tagSets) for(const standing of [-100,0,100]) cases.push([player,playerTags,npc,[8,15,22][cases.length%3],standing,skill]);
 assert.equal(cases.length,14580);
 const actual=cases.map(args=>resolveInfluenceWithTags2024(...args));
 assert.deepEqual(wire(actual),python<{influences:unknown[]}>({influences:cases}).influences);
 assert.equal(resolveInfluenceWithTags2024(axes(60,60),['RUTHLESS','MERCIFUL','OATHKEEPER','OATHBREAKER'],axes(60,60),22,100,'Persuasion').advantageState,'Normal');
 assert.equal(resolveInfluenceWithTags2024(axes(-60,-60),['RUTHLESS','MERCIFUL'],axes(-60,-60),8,-100,'Intimidation').advantageState,'Normal');
});

test('v12 OATHBREAKER is not produced by any deed; REBEL/PRAGMATIST/HERETIC have no influence branch', () => {
 const generated=new Set(categories.flatMap(category=>evaluateSocialDeed2024(state(),{deedId:category,category,targetFactionId:'target',magnitude:1,isPublic:true},factions).reputationTags));
 assert.equal(generated.size,7);
 assert.ok(!generated.has('OATHBREAKER'));
 for(const tag of ['REBEL','PRAGMATIST','HERETIC'] as ReputationTag[]) for(const npc of alignments) for(const skill of skills) assert.deepEqual(resolveInfluenceWithTags2024(axes(0,0),[tag],npc,15,0,skill),resolveInfluenceWithTags2024(axes(0,0),[],npc,15,0,skill));
});

test('v12 explicit unused Python clamp discrepancy fixture: negative halves differ from native Math.round', () => {
 // This helper is NOT called by py_evaluate_social_deed; its actual deed path uses js_round.
 const values=[-99.5,-20.5,-1.5,-0.5,0.5,1.5];
 const reference=python<{unusedClamp:number[]}>({unusedClamp:values}).unusedClamp;
 assert.deepEqual(reference,[-100,-21,-2,-1,1,2]);
 const native=values.map(value=>Math.max(-100,Math.min(100,Math.round(value))));
 assert.deepEqual(native,[-99,-20,-1,-0,1,2]);
 assert.notDeepEqual(reference,native,'known unused helper discrepancy must remain visible');
});

test('v12 signed zero is preserved natively and normalized only at the JSON boundary', () => {
 const native=computeAlignmentResonance2024(axes(-100,-100),axes(54,-100)); // 100 - 0.65*154 = -0.1
 assert.ok(Object.is(native,-0));
 assert.equal(python<{resonances:number[]}>({resonances:[[axes(-100,-100),axes(54,-100)]]}).resonances[0],0);
 assert.equal(wire(native),0);
});
