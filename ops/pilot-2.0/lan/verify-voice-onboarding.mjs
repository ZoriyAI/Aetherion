// Voice-proof setup uses the same visible world-first route as other LAN proofs.
// It prepares a review only; the caller retains the explicit CREATE action.
import {chooseEndingHeroes} from './verify-ending-world.mjs';

export function chooseVoicePair(page,locale,observe=async()=>{}) {
  const names=locale==='RU'?['Рада','Марк']:['Rada','Mark'];
  return chooseEndingHeroes(page,locale,['p1','p2'],names,observe,['SORCERER','FIGHTER']);
}
