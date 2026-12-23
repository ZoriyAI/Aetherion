import type {Game,RNG} from './game.ts';
import type {RollPurpose,View} from './contract.ts';

/** Parallel metadata keeps the existing persisted dice evidence shape intact. */
export function appendPurposeDie(roll:NonNullable<View['lastRoll']>,sides:number,value:number,purpose:RollPurpose){
 const dice=roll.dice??=[];
 const purposes=roll.dicePurposes??=dice.map(()=>null);
 dice.push({sides,value});purposes.push(purpose);
}

/** Capture only the dice the authoritative effect actually requests. */
export function recordEffectRoll(g:Game,purpose:RollPurpose,label:string,rng:RNG,effect:(rng:RNG)=>number):number {
 const dice:{sides:number,value:number}[]=[];
 const total=effect((lo,hi)=>{const value=rng(lo,hi);dice.push({sides:hi,value});return value;});
 if(dice.length)g.lastRoll={purpose,diceOnly:true,dice,dicePurposes:dice.map(()=>purpose),
  label,face:dice[0].value,rawFaces:dice.map(die=>die.value),bonus:total-dice.reduce((sum,die)=>sum+die.value,0),dc:0,total,success:true};
 return total;
}
