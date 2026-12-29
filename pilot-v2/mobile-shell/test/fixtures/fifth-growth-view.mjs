// Deliberately distinctive server-shaped gains ensure the client never derives HP.
export const fifthSubclasses={BARBARIAN:'BERSERKER',BARD:'LORE',CLERIC:'LIFE',DRUID:'LAND',FIGHTER:'CHAMPION',MONK:'OPEN_HAND',PALADIN:'DEVOTION',RANGER:'HUNTER',ROGUE:'THIEF',SORCERER:'DRACONIC',WARLOCK:'FIEND',WIZARD:'EVOKER'};
export function fifthView(mode='CHOOSE',basis='FIGHTER') {
  const level=mode==='EARNED'?5:4,die=10;
  return {phase:'PLAY',revision:12,seat:'p1',company:{starter:'p1',premise:'Renderer verification',heroes:[{seat:'p1',character:'Own hero',basis,skin:null},{seat:'p2',character:'Other hero',basis:'WIZARD',skin:null}]},
    world:{place:'Verification place',person:'Verification person',need:'An open question',opening:'',central:'',side:''},recent:[],decisions:{},
    sheet:{strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE',...(['PALADIN','RANGER'].includes(basis)?{fightingStyle:'DEFENSE'}:{})},
    runtime:{currentHp:15,maxHp:22,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,concentration:null,resources:[],slots:[],movementLeft:30,availableHitDice:Array.from({length:level},()=>die),lastLongRest:null},
    growth:{level,mode:'EARNED',die,modifier:1,fixedGain:7,evidence:'First achievement',face:null,gain:7,
      third:{mode:'EARNED',basis,subclass:fifthSubclasses[basis],evidence:'Second achievement',face:null,gain:17,fixedGain:17,rollGains:[11,12,13,14,15,16,17,18,19,20]},
      fourth:{mode:'EARNED',evidence:'Third achievement',face:null,gain:47,options:[{abilities:['DEX','CON'],scoresBefore:[14,13],scoresAfter:[15,14],fixedGain:47,rollGains:[41,42,43,44,45,46,47,48,49,50],armorClass:19}]},
      fifth:{mode,evidence:['CHOOSE','EARNED'].includes(mode)?'Fourth achievement':null,face:null,gain:mode==='EARNED'?707:null,fixedGain:707,rollGains:[101,307,211,415,809,613,719,823,929,1031],proficiency:3}}};
}
