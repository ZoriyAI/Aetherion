import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {loadTurnSeal,publicArtworkPng} from './public-art.mjs';

const source=await readFile(new URL('../../../unreal/Content/TableArt/TurnSeal.png',import.meta.url));
const chunks=bytes=>{
 const result=[];
 for(let offset=8;offset<bytes.length;){
  const end=offset+bytes.readUInt32BE(offset)+12;
  result.push({type:bytes.toString('ascii',offset+4,offset+8),bytes:bytes.subarray(offset,end)});offset=end;
 }
 return result;
};
test('public seal retains exact encoded pixels, RGBA and dimensions without Blender file metadata',()=>{
 const publicBytes=publicArtworkPng(source),items=chunks(publicBytes);
 assert.equal(publicBytes.readUInt32BE(16),512);assert.equal(publicBytes.readUInt32BE(20),512);assert.equal(publicBytes[25],6);
 assert.deepEqual(items.filter(c=>['IHDR','IDAT','IEND'].includes(c.type)),chunks(source).filter(c=>['IHDR','IDAT','IEND'].includes(c.type)));
 assert.ok(!items.some(c=>['tEXt','zTXt','iTXt'].includes(c.type)&&c.bytes.subarray(8,13).equals(Buffer.from('File\0'))));
 assert.deepEqual(publicArtworkPng(publicBytes),publicBytes);
});
test('the source preview loads the one canonical seal through its explicit allowlist loader',async()=>{
 const loaded=await loadTurnSeal(fileURLToPath(new URL('.',import.meta.url)));
 assert.equal(loaded.mime,'image/png');assert.deepEqual(loaded.bytes,publicArtworkPng(source));
});
test('invalid or incomplete public PNG is rejected before serving',()=>{
 for(const bytes of [Buffer.from('not a png'),source.subarray(0,source.length-1),Buffer.concat([source,Buffer.from('extra')])])
  assert.throws(()=>publicArtworkPng(bytes),/INVALID_PUBLIC_PNG/);
});
