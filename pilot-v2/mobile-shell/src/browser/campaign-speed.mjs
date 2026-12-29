import {speciesBaseSpeed} from './campaign-species.mjs';

export function speedChoice(form,values,{client,t},kit) {
  const hero=client.view.company.heroes.find(hero=>hero.seat===client.view.seat);
  const speed=speciesBaseSpeed(hero);
  if(speed===null) {
    kit.select(form,'speed','speed',[['',t('choose')],['30','30'],['35','35']]).inputMode='numeric';
    kit.add(form,'p',t('speedHelp'));
    return;
  }
  values.speed=String(speed);
  kit.add(form,'p',t('speed')+': '+speed);
  kit.add(form,'p',t('speedAutomatic'));
}
