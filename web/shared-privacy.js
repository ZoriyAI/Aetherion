/** A private reply belongs to one held reveal attempt, never to the room model.
 * The controller retains identities only; the private body is returned once to
 * the curtain DOM and is never cached, narrated or replayed after reconnect. */
export function createSharedPrivacy(){
 let seat=null,held=null,turn=null;
 const close=()=>{seat=null;held=null;turn=null;};
 return {
  get seat(){return seat},
  open(index){if(!Number.isInteger(index)||index<1||index>4)throw new RangeError('Invalid private seat');close();seat=index;},
  hold(key){if(seat===null||held!==null)return false;held=key;return true;},
  expect(id){if(held===null||typeof id!=='string'||!id)return false;turn=id;return true;},
  accept(packet){
   if(held===null||turn===null||packet.type!=='PRIVATE_INFO'||packet.seat_index!==seat||packet.turn_id!==turn)return null;
   turn=null;
   return Array.isArray(packet.observations)&&packet.observations.every(line=>typeof line==='string')?[...packet.observations]:null;
  },
  release(key){if(held===null||held!==key)return false;close();return true;},
  close
 };
}
