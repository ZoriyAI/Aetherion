import type {Game} from '../../src/game.ts';
import type {Scene} from '../../src/table-scene.ts';
import {sealGrid} from '../../src/tactical-lock.ts';
import {hydrateSoloGrid} from '../../src/solo-grid.ts';
import {hydratePartyGrid} from '../../src/party-grid.ts';

// Tests inserting a mid-turn save directly must reproduce the server's save
// boundary. Never manufacture a valid stamp when *loading* an unsealed board.
export function soloFixtureJson(id:string,state:Game){
 const g=structuredClone(state);
 if(g.enemy)sealGrid(id,hydrateSoloGrid(g));
 return JSON.stringify(g);
}
export function partyFixtureJson(id:string,state:Scene){
 const s=structuredClone(state);
 if(s.combat)sealGrid(id,hydratePartyGrid(s.combat));
 return JSON.stringify(s);
}
