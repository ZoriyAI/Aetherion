import {renderCampaign} from '../src/browser/campaign-view.mjs';
export const operation='a'.repeat(32),gameId='b'.repeat(32);
export function base() {
  return {phase:'PLAY',revision:7,seat:'p1',company:{starter:'p1',premise:'Fixture world',heroes:[
    {seat:'p1',character:'Hero',basis:'FIGHTER'},{seat:'p2',character:'Friend',basis:'WIZARD'}]},
    sheet:{strength:16,dexterity:12,constitution:14,intelligence:10,wisdom:10,charisma:8,
      classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'},
    runtime:{currentHp:12,maxHp:12,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,
      slots:[],concentration:null,resources:[{pool:'SECOND_WIND',left:1,maximum:2}],movementLeft:30,availableHitDice:[10],lastLongRest:null},
    world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},
    recent:[],decisions:{},pending:null,plan:null,lastRoll:null,activity:null,battle:null};
}
export function offer(skill='PERSUASION',dice=[7,12]) {
  return {...base(),parleyMind:{roll:7,dice,total:12,dc:15,skill,person:'Keeper',words:'Let us stop fighting.',ceasefire:true}};
}
export function result(spent=true,ended=false) {
  const view=base();view.runtime.resources[0].left=spent?0:1;
  return {...view,parleyMindResult:{face:3,total:spent?15:14,dc:15,spent},battle:{next:'p1',reaction:false,ended,
    round:1,distance:5,canAct:false,canMove:true,hit:null,damage:null,dice:[3],legal:ended?[]:['END_TURN'],
    ...(ended?{outcome:'TRUCE'}:{})},answer:{kind:'ANSWER',reply:'The keeper replies.',development:''}};
}
export class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.value='';this.attributes={};}
  append(node) {this.children.push(node);node.parent=this;}
  replaceChildren() {this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  setCustomValidity(value) {this.validationMessage=value;}
  addEventListener() {}
  reportValidity() {return true;}
}
export const walk=node=>[node,...node.children.flatMap(walk)];
export const buttons=node=>walk(node).filter(item=>item.tagName==='button');
export function context(view,locale) {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};ctx.draw=()=>renderCampaign(ctx);return ctx;
}
