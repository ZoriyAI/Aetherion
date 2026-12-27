import {renderCampaign} from '../src/browser/campaign-view.mjs';
export const operation='a'.repeat(32),gameId='b'.repeat(32);
export function surgeView(grouped=false) {
  const view={phase:'PLAY',revision:7,seat:'p1',company:{starter:'p1',premise:'Fixture world',heroes:[
    {seat:'p1',character:'Hero',basis:'FIGHTER'}]},sheet:{strength:16,dexterity:12,constitution:14,
    intelligence:10,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',
    armor:null,shield:false,defense:'STANDARD',order:'NONE'},
    growth:{level:2,mode:'EARNED',die:10,modifier:2,fixedGain:8,gain:8,face:null,evidence:'A saved achievement'},
    runtime:{currentHp:20,maxHp:20,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],
      exhaustion:0,slots:[],concentration:null,resources:[{pool:'ACTION_SURGE',left:1,maximum:1}],
      movementLeft:30,availableHitDice:[10,10],lastLongRest:null},
    world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},
    battle:{next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:false,canMove:true,
      hit:null,damage:null,dice:[],legal:['ACTION_SURGE','END_TURN']}};
  if (grouped) Object.assign(view.battle,{acting:'p1',members:[{id:'p1',name:'Hero',x:0,y:0,down:false},
    {id:'resident:opening',name:'Keeper',x:5,y:0,down:false}]});
  return view;
}
export function activated(grouped=false) {
  const view=surgeView(grouped);
  view.runtime.resources[0].left=0;
  Object.assign(view.battle,{surgeAction:true,canAct:true,legal:['DASH','DODGE','END_TURN']});
  return view;
}
class Element {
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
