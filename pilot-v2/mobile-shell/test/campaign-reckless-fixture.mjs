import {surgeView} from './campaign-surge-fixture.mjs';
export function fixture(grouped=false) {
  const view=surgeView(grouped);view.company.heroes[0].basis='BARBARIAN';
  Object.assign(view.growth,{die:12,fixedGain:9,gain:9});view.runtime.resources=[];
  const suffix=grouped?':resident:opening':'';
  const attacks=['STRIKE','WEAPON','WEAPON_2H',...(grouped?['SAP','SAP_2H','VEX','SLOW','TOPPLE','TOPPLE_2H','PUSH5','PUSH5_2H','PUSH10','PUSH10_2H']:[])].map(key=>key+suffix);
  Object.assign(view.battle,{canAct:true,legal:[...attacks,...attacks.map(key=>'RECKLESS_'+key),'END_TURN']});return view;
}
