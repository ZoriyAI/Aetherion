import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

// Preserve encoded pixels while removing Blender's source-file metadata from public art.
export function publicArtworkPng(bytes) {
  const signature=Buffer.from('89504e470d0a1a0a','hex');
  if (!bytes.subarray(0,8).equals(signature)) throw Error('INVALID_PUBLIC_PNG');
  const chunks=[signature];
  for (let offset=8; offset+12<=bytes.length;) {
    const size=bytes.readUInt32BE(offset),end=offset+12+size;
    if (end>bytes.length) break;
    const type=bytes.toString('ascii',offset+4,offset+8);
    const sourceFile=['tEXt','zTXt','iTXt'].includes(type)
      && bytes.subarray(offset+8,offset+13).equals(Buffer.from('File\0'));
    if (!sourceFile) chunks.push(bytes.subarray(offset,end));
    if (type==='IEND' && size===0 && end===bytes.length) return Buffer.concat(chunks);
    offset=end;
  }
  throw Error('INVALID_PUBLIC_PNG');
}

// Only this named texture is exposed. Request URLs never become filesystem paths.
export async function loadTurnSeal(bundled) {
  let bytes;
  try { bytes=await readFile(join(bundled,'art','TurnSeal.png')); }
  catch (error) {
    if (error.code!=='ENOENT') throw error;
    bytes=await readFile(join(bundled,'../../../unreal/Content/TableArt/TurnSeal.png'));
  }
  return {mime:'image/png',bytes:publicArtworkPng(bytes)};
}
