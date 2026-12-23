import type {ClassId} from './classes.ts';
/** SRD5.2 Barbarian/Fighter tables pp28/47 and class features pp54/58/62.
 * Pure capacity authority; each class's actual selections remain separate. */
export function masteryCapacity(classId:ClassId,level:number):number{
 if(!Number.isSafeInteger(level)||level<1||level>20)throw new RangeError('Invalid mastery class level');
 return classId==='fighter'?level>=16?6:level>=10?5:level>=4?4:3:classId==='barbarian'?level>=10?4:level>=4?3:2:['paladin','ranger','rogue'].includes(classId)?2:0;
}
