import test from 'node:test';
import assert from 'node:assert/strict';
import {vocabulary,worldBookEntries,showVocabulary} from '../src/browser/campaign-world-terms.mjs';
import {filterWorldBook,bookCategories} from '../src/browser/campaign-world-book.mjs';
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.value='';}
 append(node){this.children.push(node);}
 set textContent(value){this.children=[];this.text=String(value);}
 get textContent(){return (this.text??'')+this.children.map(child=>child.textContent).join(' ');}
 setAttribute(key,value){this.attributes[key]=value;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
function render(terms,locale='RU',extras={}){
 const root=new Element('main'),state={locale,...extras};
 const add=(parent,tag,text='',className='')=>{const node=new Element(tag);node.textContent=text;node.className=className;parent.append(node);return node;};
 const book=showVocabulary(root,{terms,state,add});return {root,state,book};
}
for(const locale of ['RU','EN']){
 test(locale+' has every canonical term, ten species, accurate spell checks and unchanged identities',()=>{
  const terms={locale,names:{'classWIZARD':'Local mage','spell:poison-spray':'Local cloud'},appearances:{'spell:poison-spray':'Visible spray'},portraits:{WIZARD:{path:'Local path',hook:'Local hook'}}};
  const before=JSON.stringify(terms),entries=worldBookEntries(terms,locale);
  for(const key of Object.keys(vocabulary(locale)))assert.ok(entries.some(entry=>entry.key===key&&entry.effect),key);
  assert.equal(entries.filter(entry=>entry.category==='species').length,10);
  const poison=entries.find(entry=>entry.key==='spell:poison-spray');assert.equal(poison.appearance,'Visible spray');
  assert.match(poison.effect,locale==='RU'?/атака/:/attack/);assert.doesNotMatch(poison.effect,/Constitution|Телосложения/);
  const mage=entries.find(entry=>entry.key==='classWIZARD');assert.equal(mage.hook,'Local hook');assert.ok(mage.comparison.strong);assert.ok(mage.comparison.weak);
  assert.deepEqual(filterWorldBook(entries,'LOCAL MAGE').map(entry=>entry.key),['classWIZARD']);
  assert.ok(filterWorldBook(entries,vocabulary(locale).classWIZARD).some(entry=>entry.key==='classWIZARD'));
  render(terms,locale);assert.equal(JSON.stringify(terms),before);
 });
 test(locale+' book works without client, searches all categories, toggles names and keeps keyboard-native details',()=>{
  const {root,state,book}=render({locale,names:{'classWIZARD':'Local mage'}},locale);
  assert.equal(book.tagName,'details');
  assert.equal(walk(root).filter(node=>node.attributes['data-world-term']).length,12);
  const input=walk(root).find(node=>node.type==='search');input.value=vocabulary(locale)['spell:poison-spray'];input.oninput();
  assert.deepEqual(walk(root).filter(node=>node.attributes['data-world-term']).map(node=>node.attributes['data-world-term']),['spell:poison-spray']);
  const toggle=walk(root).find(node=>node.className==='world-book-toggle');toggle.onclick();assert.equal(state.bookNames,true);assert.equal(state.worldBookOpen,true);
  assert.equal(toggle.attributes['aria-pressed'],'true');
  assert.ok(walk(root).some(node=>node.attributes.role==='status'));
 });
}
test('legacy/mismatched locale contributes no world prose and no origin inventions',()=>{
 const terms={locale:'RU',names:{classWIZARD:'Секретное имя'},setting:{world:'Русский мир',origins:[{id:'one',life:'Русская жизнь',background:'SAGE'}],peoples:['Народ']},species:{HUMAN:{title:'Народное имя',description:'Русский образ'}}};
 const {root}=render(terms,'EN');assert.doesNotMatch(root.textContent,/Русск|Секрет|Народ/);
 for(const value of [undefined,{locale:'RU'},{locale:'RU',names:{},setting:{origins:null}},{locale:'RU',setting:{origins:[null,{}]}}])assert.doesNotThrow(()=>render(value));
 const entries=worldBookEntries(terms,'RU');assert.equal(entries.filter(entry=>entry.category==='origins').length,1);
 assert.equal(entries.find(entry=>entry.category==='origins').canonical,vocabulary('RU').SAGE);
 assert.ok(bookCategories.every(group=>entries.some(entry=>entry.category===group)));
});
