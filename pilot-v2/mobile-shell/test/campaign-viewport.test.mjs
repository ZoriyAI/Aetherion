import test from 'node:test';
import assert from 'node:assert/strict';
import {bindTableViewport} from '../src/browser/campaign.mjs';

function phone() {
  const styles=new Map(),view=Object.assign(new EventTarget(),{height:772,offsetTop:0,scale:1});
  const host=Object.assign(new EventTarget(),{visualViewport:view,innerHeight:772,requestAnimationFrame(fn){fn();}});
  const sheet={scrollTop:80,getBoundingClientRect(){return {top:60,bottom:325};},contains(n){return n===field;}};
  const field={tagName:'TEXTAREA',getBoundingClientRect(){return {top:280,bottom:399,height:119};}};
  const doc=Object.assign(new EventTarget(),{getElementById(){return sheet;},activeElement:field,
    body:{style:{setProperty:(k,v)=>styles.set(k,v),removeProperty:k=>styles.delete(k)}}});
  return {host,view,styles,sheet,doc,resize:(height,top=0,scale=1)=>{
    Object.assign(view,{height,offsetTop:top,scale});view.dispatchEvent(new Event('resize'));
  }};
}
test('the on-screen keyboard moves only the book, leaving native zoom intact',()=>{
  const p=phone();bindTableViewport(p.doc,p.host);assert.equal(p.styles.size,0);
  p.resize(408,43);assert.equal(p.styles.get('--table-height'),'408px');assert.equal(p.styles.get('--table-top'),'43px');
  assert.ok(p.sheet.scrollTop>80);const edited=p.sheet.scrollTop;
  p.resize(318,125,1.5);assert.equal(p.styles.size,0);assert.equal(p.sheet.scrollTop,edited);
  p.resize(772);assert.equal(p.styles.size,0);
});
test('turning the phone and returning from the keyboard clear height overrides',()=>{
  const p=phone();bindTableViewport(p.doc,p.host);p.resize(413);
  p.host.innerHeight=390;p.resize(390);assert.equal(p.styles.size,0);
  assert.doesNotThrow(()=>bindTableViewport({},{}));
});
