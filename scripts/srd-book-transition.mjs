/** One reviewed source transition, not a general same-priority overwrite policy.
 * Manifest generated from git show 818a7b0e52ec147641ba436b9aecf580bcb1ab85:data/aetherion-canonical-books2024.json
 * and the exact reviewed v2 file. Pins include every projected column, including
 * serialized raw/payload property order; a recomputed record_hash alone is insufficient.
 * Runtime does not need Git or a historical source file.
 */
import {createHash} from 'node:crypto';
import {CANONICAL_BOOKS_SOURCE_SHA256,canonicalBookJson,canonicalBookProjection,assertCanonicalBookRow} from '../src/srd-adapter/books-integrity.ts';

export const CANONICAL_BOOKS_V1_TO_V2=Object.freeze({
 fromCommit:'818a7b0e52ec147641ba436b9aecf580bcb1ab85',
 fromBlob:'d0cf87c3fa58c2a852370131d20017cf92e6acb3',
 fromSourceSha256:'66c552f6ff9109b25bfb3c92335fadb3ccebf3f10603ab0a3b890a9d4be6bd71',
 toSourceSha256:'6692dfbc7761fea9fb3abf55e8330be2c2ac783420c53d277f7d78233eb35ced',
 recordCount:110,
});
// entity_key -> [exact v1 projection hash, exact v2 projection hash].
const projections=Object.freeze({
 "armor:breastplate":Object.freeze(["fc44434365232207e4c59ef6fe3be095c54973bd30234e13e1cc594fc402e9a1","fc44434365232207e4c59ef6fe3be095c54973bd30234e13e1cc594fc402e9a1"]),
 "armor:chain-mail":Object.freeze(["8f22556468c265344c9e6a645597dac60f876704b66eca721d850bf88c122fbd","8f22556468c265344c9e6a645597dac60f876704b66eca721d850bf88c122fbd"]),
 "armor:chain-shirt":Object.freeze(["d4dbafd57646814f5c0ce2c67ef44e1171406b2bc9b58083401c2e8c54620541","d4dbafd57646814f5c0ce2c67ef44e1171406b2bc9b58083401c2e8c54620541"]),
 "armor:half-plate":Object.freeze(["73789b26a007d8d415129054e48f5796beffa1975b41795b24741928801407c5","73789b26a007d8d415129054e48f5796beffa1975b41795b24741928801407c5"]),
 "armor:hide":Object.freeze(["8bba021b2df43daa4ad228fff6e8d25f29cba5e8d37dd82fc6ee374f05471a02","8bba021b2df43daa4ad228fff6e8d25f29cba5e8d37dd82fc6ee374f05471a02"]),
 "armor:leather":Object.freeze(["c9cc2793e4d0f7ff86069c637550aebeff0796520d357bace28b5ce02bfbb8be","c9cc2793e4d0f7ff86069c637550aebeff0796520d357bace28b5ce02bfbb8be"]),
 "armor:padded":Object.freeze(["632fb33a7849e4bbbe2298bcbff1c49a11b43e2272ce8b54510c073b2bca0e11","632fb33a7849e4bbbe2298bcbff1c49a11b43e2272ce8b54510c073b2bca0e11"]),
 "armor:plate":Object.freeze(["22368dd06a1b4e4835bc8cea49364c3101791c4907a99c10636311985762cd88","22368dd06a1b4e4835bc8cea49364c3101791c4907a99c10636311985762cd88"]),
 "armor:ring-mail":Object.freeze(["1087e29ae659cf42184e1e9a03d21245cfb77621f62fd914292521d19020ec01","1087e29ae659cf42184e1e9a03d21245cfb77621f62fd914292521d19020ec01"]),
 "armor:scale-mail":Object.freeze(["1aea52ee8fb60acc22c9360473f8009d814138c5fbedb893558f0e1e46fb3d4b","1aea52ee8fb60acc22c9360473f8009d814138c5fbedb893558f0e1e46fb3d4b"]),
 "armor:shield":Object.freeze(["c161fdf04cdae0801b13b5faff07ffa43220ae613ed523a1e3f32afca2300019","795c8b41456fb05fce43662f345a2ef2809cd86d5c44d7545a040941745ce65e"]),
 "armor:splint":Object.freeze(["746194ec15b356b9280faf3dd51d89de77045b30e070b1c7bc0dfec53ec0fe2d","746194ec15b356b9280faf3dd51d89de77045b30e070b1c7bc0dfec53ec0fe2d"]),
 "armor:studded-leather":Object.freeze(["f63145dbadac2455de7d90544b5da2485f516ac365d2c056f0b97afca42dd6f3","f63145dbadac2455de7d90544b5da2485f516ac365d2c056f0b97afca42dd6f3"]),
 "market:chain-mail":Object.freeze(["4c135213302e6800c999d8eec9027dcf5aec49b39e7d79eb7ae5927756d696fb","4c135213302e6800c999d8eec9027dcf5aec49b39e7d79eb7ae5927756d696fb"]),
 "market:dagger":Object.freeze(["54aea6230c2bad5dbb56a62adedf076a822e131ef90da492a53a7afe72fe62d6","54aea6230c2bad5dbb56a62adedf076a822e131ef90da492a53a7afe72fe62d6"]),
 "market:greatclub":Object.freeze(["32cd7e546b21ebdb2002a3ca87bb2b7ba6ee2d0ace439d69f8e49123ccfbd0d1","32cd7e546b21ebdb2002a3ca87bb2b7ba6ee2d0ace439d69f8e49123ccfbd0d1"]),
 "market:leather":Object.freeze(["12964b9af5c9f888d0b8a49eac72fed25e3bdf4066206603c7298c35b2271f91","12964b9af5c9f888d0b8a49eac72fed25e3bdf4066206603c7298c35b2271f91"]),
 "market:longsword":Object.freeze(["e718453066e6cd0f481cd60efd30c74f2ca9ad7b9da61040ca399c2b161f1bde","e718453066e6cd0f481cd60efd30c74f2ca9ad7b9da61040ca399c2b161f1bde"]),
 "market:oil":Object.freeze(["e3f7cac1e80799ec91fb85200e50e0c46cbc56f2feeb735abcc781372e0411e1","e3f7cac1e80799ec91fb85200e50e0c46cbc56f2feeb735abcc781372e0411e1"]),
 "market:pearl":Object.freeze(["3f15394191e92d24cf12994d16e0ded04dd12ec9ba254fd4a8e3a65f31b0a118","3f15394191e92d24cf12994d16e0ded04dd12ec9ba254fd4a8e3a65f31b0a118"]),
 "market:potion":Object.freeze(["e5019b4842e526001453215d91602c149a8a1bc8a81aaf106e4416f2ad8e38ff","e5019b4842e526001453215d91602c149a8a1bc8a81aaf106e4416f2ad8e38ff"]),
 "market:shield":Object.freeze(["65f03b6c28f05d1ca9523786a3703b496c8f70efd281592ed9ca02b8e6e425f4","65f03b6c28f05d1ca9523786a3703b496c8f70efd281592ed9ca02b8e6e425f4"]),
 "market:shortsword":Object.freeze(["bec8b015a593f4993ff1aff6b6f3916eaa9e1e8715d07b0d935b82842574ce13","bec8b015a593f4993ff1aff6b6f3916eaa9e1e8715d07b0d935b82842574ce13"]),
 "market:sickle":Object.freeze(["1d1a5861fc0daa3b8d7d789e16e3a7ca4b90af27ff74de208d9bbbd266cc8dc9","1d1a5861fc0daa3b8d7d789e16e3a7ca4b90af27ff74de208d9bbbd266cc8dc9"]),
 "market:thieves-tools":Object.freeze(["ff29f6de6de20a2b34b34117765c998b0121e578356ac46b77ad5f7d8be4915d","ff29f6de6de20a2b34b34117765c998b0121e578356ac46b77ad5f7d8be4915d"]),
 "market:tinderbox":Object.freeze(["8d902db46804c92bc7f357f32f0c659f49386e06a1af6aaa020ec9d98dd667d5","8d902db46804c92bc7f357f32f0c659f49386e06a1af6aaa020ec9d98dd667d5"]),
 "market:torch":Object.freeze(["7286646462a9b7d7f3c653ae5d5f0606706dfb3ea4203677529041a24247fdc0","7286646462a9b7d7f3c653ae5d5f0606706dfb3ea4203677529041a24247fdc0"]),
 "monster:giant-spider":Object.freeze(["fa0a0b46ba5dcacab408b06da1047bf92ea9c06feae469a5648ca7ded87a5392","a44f33bde419b363a444f2a58dd2b1555610e34ccf9232daaa3efe5c232169c1"]),
 "monster:goblin":Object.freeze(["fc2a58cd4eaf51c731d737c12fd49c132ea51397e4bf21007e32d1b7ebdb85a1","fc2a58cd4eaf51c731d737c12fd49c132ea51397e4bf21007e32d1b7ebdb85a1"]),
 "monster:goblin-warrior":Object.freeze(["98798b2ece476f16431575a3d4648cee7aef95a1232c6559d274ed85b2bdd631","98798b2ece476f16431575a3d4648cee7aef95a1232c6559d274ed85b2bdd631"]),
 "monster:skeleton":Object.freeze(["93a1fee8203237c93412a728d212c1b8033bc4fd8b0cd8f890171fb666d6ceaa","e6e1a7d7fe4a581fba52b3e334a4312ebacf6fb6c92efbffed904aead1d3db50"]),
 "rule:bastion-event-01-50":Object.freeze(["548fce8ef6ed2862ea1eb3c387725ab90ebe0f826e1ecc9b330677ace63ce1b5","fa3345402147c91d7d7ca7f85e7166b0274f459fca71bf169ed3c17020fc9228"]),
 "rule:bastion-event-51-55":Object.freeze(["2afcf2ee5c8ef61238e93371674449a8b0fe1a08441ba87101e58a991f35c6b9","f7130a87ab14d2eb9026c761399d25fa5ae32974e2e3d90fcf48a790bb358290"]),
 "rule:bastion-event-56-58":Object.freeze(["ce1ae7afd3cb70f00b2c20061ae3707b52cc825696c667ab296519cfb59ef9a2","efa06d57c5ebaa7a049a7a8a1850a74427482844946c790073b9884d70a35373"]),
 "rule:bastion-event-59-63":Object.freeze(["623fe7bf60c58f0a13f437b198c3bb583e9460610a03afdb31701bf45ac7c552","4eb5ffd79d598d9ebcea883232ddd91a72242ab8b36e31b0c5bf33aa075eed17"]),
 "rule:bastion-event-64-72":Object.freeze(["4d583a0d5b673ea61f58903bd3a56f08a298ed955dbbefec81647e705fb7b0ad","f902e8cb02be6dae5ddc0e700f28e132d81f0c78733c9991caba074b4b4ba95e"]),
 "rule:bastion-event-73-76":Object.freeze(["0d69643bc9cf044eb25a49db88695a2ed819ff82627c8076463fcf9c6b18bb04","b3347c4870e8ce2124a0eb6a18d26646046589592171d02cfc97979b4d99fcbe"]),
 "rule:bastion-event-77-79":Object.freeze(["e93abd84c0981eb313900d809763e37c0386995fc21d57f47f3f5ac1c94ea34c","5bac3f3cc5b1bee1b46a333658f2b3a602cfa27658a30616eeef0f298ffc6b10"]),
 "rule:bastion-event-80-83":Object.freeze(["e2ddc556bdd0e97b65bf304aeb23ec6e958d39b6c400c4e5db8a484343eca478","60c77eb7a160c0e54678b010af0559e6cd73cbad79d33bcdf095101e6ccc0e52"]),
 "rule:bastion-event-84-91":Object.freeze(["8299ac639eb6358a89ed9e90dac803228abc7a24b48224a4d466cf33490bd016","243e3f046b987b9698e406ff6b9fe21e6f19ab3fa70eadeb26a158835358b401"]),
 "rule:bastion-event-92-98":Object.freeze(["b0f991366022190d970cf0db49a4335dedf869f32b26d8358242708c23d47b0a","26b6f8d76e38b364a0c571fb713f0cfe6177e329c6415a92752b1fe16b582ae3"]),
 "rule:bastion-event-99-100":Object.freeze(["f0d8158302dcac1b4f006324b7274442d12713bb2124005eaea2982ff5b5c828","eeef06a450a16036130ca60a7c1104a033799e77e322c8adc0e8d879db913790"]),
 "rule:condition-blinded":Object.freeze(["7930b99b73af0ffa4b9d7a26db45ef119f0966653925e92aba60b38741afd9c8","7930b99b73af0ffa4b9d7a26db45ef119f0966653925e92aba60b38741afd9c8"]),
 "rule:condition-charmed":Object.freeze(["e0b0a2aeaa3384c9a8e9f3a33b67393f5fb484acdd1d0ada90c8177b323d27b1","e0b0a2aeaa3384c9a8e9f3a33b67393f5fb484acdd1d0ada90c8177b323d27b1"]),
 "rule:condition-deafened":Object.freeze(["25220d9ccead7d3475f667eb1acf4c93cf2c48cb65ed4ef6d71268b1d404eeff","25220d9ccead7d3475f667eb1acf4c93cf2c48cb65ed4ef6d71268b1d404eeff"]),
 "rule:condition-exhaustion":Object.freeze(["8053a5829482c383b9a9d2654b6353095e94dd520621d7cb8c591017ab064903","8053a5829482c383b9a9d2654b6353095e94dd520621d7cb8c591017ab064903"]),
 "rule:condition-frightened":Object.freeze(["1af0d5c7a392182268c1ed10a0239f7ddecba6c3548130f31c42d71993c7261f","1af0d5c7a392182268c1ed10a0239f7ddecba6c3548130f31c42d71993c7261f"]),
 "rule:condition-grappled":Object.freeze(["beb07661203704f887990e81d5cf0f269c7f5d11f292996d4d7ecb6d4c7a9867","beb07661203704f887990e81d5cf0f269c7f5d11f292996d4d7ecb6d4c7a9867"]),
 "rule:condition-incapacitated":Object.freeze(["e23ccd957b7f85e43a2d9cde6ac91b872b1d77cfc74f931101b467cc4a07f189","e23ccd957b7f85e43a2d9cde6ac91b872b1d77cfc74f931101b467cc4a07f189"]),
 "rule:condition-invisible":Object.freeze(["b5ba1460c3657e89eb13053f0426ff0cd34bd9bd41a32eef50f58f6c6500d0a4","b5ba1460c3657e89eb13053f0426ff0cd34bd9bd41a32eef50f58f6c6500d0a4"]),
 "rule:condition-paralyzed":Object.freeze(["9897e8a60aabc244372aee425add7058212bca5bae0ceee0ec93d570fcd1017d","9897e8a60aabc244372aee425add7058212bca5bae0ceee0ec93d570fcd1017d"]),
 "rule:condition-petrified":Object.freeze(["de520bb4efa2c210014bf88a04dbe82554ee502ef5201694bdac4e9895378c48","de520bb4efa2c210014bf88a04dbe82554ee502ef5201694bdac4e9895378c48"]),
 "rule:condition-poisoned":Object.freeze(["ef266f28ded2eef353ec5e6dc22fc9ec78362c241b85b713330f276c8676e65d","ef266f28ded2eef353ec5e6dc22fc9ec78362c241b85b713330f276c8676e65d"]),
 "rule:condition-prone":Object.freeze(["a0c98d2356910431e24a4c197187c94fc4577454d8c757f1bc9e0d57a610adf9","a0c98d2356910431e24a4c197187c94fc4577454d8c757f1bc9e0d57a610adf9"]),
 "rule:condition-restrained":Object.freeze(["f3fa210ba1e234175ef8c8f6f40ecfb5dd0a232e67f9aa478136fcd395788b39","f3fa210ba1e234175ef8c8f6f40ecfb5dd0a232e67f9aa478136fcd395788b39"]),
 "rule:condition-stunned":Object.freeze(["270a87793e5f1b453fde6856e9b04117de1bd7dd1a8289720e9366c3cd738aea","270a87793e5f1b453fde6856e9b04117de1bd7dd1a8289720e9366c3cd738aea"]),
 "rule:condition-unconscious":Object.freeze(["2f515bf2e5a9c193a522649f5ad27b32f1f2ed2f41c43ac5cb177fec34e0d217","2f515bf2e5a9c193a522649f5ad27b32f1f2ed2f41c43ac5cb177fec34e0d217"]),
 "rule:fly":Object.freeze(["2f91191e3da4c2ebb25aaa666a0a273fe237e449fe2195851bc4923c915b0aaa","2f91191e3da4c2ebb25aaa666a0a273fe237e449fe2195851bc4923c915b0aaa"]),
 "rule:light":Object.freeze(["0bfd21fd47be7ccf8d9a597f3ab002877a0e1644ad7f78c220de9a5d8fe148f9","0bfd21fd47be7ccf8d9a597f3ab002877a0e1644ad7f78c220de9a5d8fe148f9"]),
 "rule:mastery-cleave":Object.freeze(["411fd5a681c31f698c6c1403cdfa6b2ad1f1a065eb0557c18324c33cd1b90185","411fd5a681c31f698c6c1403cdfa6b2ad1f1a065eb0557c18324c33cd1b90185"]),
 "rule:mastery-graze":Object.freeze(["d35070518f3585bd55fb3f1d195ecf7c9540ca535d32439a95616bca754af0f0","d35070518f3585bd55fb3f1d195ecf7c9540ca535d32439a95616bca754af0f0"]),
 "rule:mastery-nick":Object.freeze(["6598c541bd878c2c6e924384dd1e578dae0ee14c4bcb33522cc21d065dfdab69","6598c541bd878c2c6e924384dd1e578dae0ee14c4bcb33522cc21d065dfdab69"]),
 "rule:mastery-push":Object.freeze(["c8b7b2f0cda6c20d15b1966c4692db099ebe38ad3a20f5fec4de19ef9cbacb0f","c8b7b2f0cda6c20d15b1966c4692db099ebe38ad3a20f5fec4de19ef9cbacb0f"]),
 "rule:mastery-sap":Object.freeze(["b332960adc4b88a80accf8ce3495278c9b6ebe89704bb9177390efecb3260904","b332960adc4b88a80accf8ce3495278c9b6ebe89704bb9177390efecb3260904"]),
 "rule:mastery-slow":Object.freeze(["3b055fb029fbfff5c9b93743d46d5ffb3b3abe63b6097fb0b31339e28dd8cdb7","3b055fb029fbfff5c9b93743d46d5ffb3b3abe63b6097fb0b31339e28dd8cdb7"]),
 "rule:mastery-topple":Object.freeze(["15ddae5a6f3874090d9ec2634d1f5c126b149142a494f01f3443398801ef685a","15ddae5a6f3874090d9ec2634d1f5c126b149142a494f01f3443398801ef685a"]),
 "rule:mastery-vex":Object.freeze(["243cd1c3f78426bae0bc5ca9c839a2b24835e82ec1bbb4e2259dc303b9d3bfc3","243cd1c3f78426bae0bc5ca9c839a2b24835e82ec1bbb4e2259dc303b9d3bfc3"]),
 "spell:acid-splash":Object.freeze(["49d501aef665ff79cb7b1724f4c527dc8e038c1bdb81b0635657407f2e5acf7d","6970aefec2f5e65d0c4d6b734a677cf3b57df25bd78452bf67a6222daf18d4f2"]),
 "spell:bane":Object.freeze(["6881a600d4e94b937356896fb001570804081e747ab288bcbfdad9922305ff01","39d0879142096b2da0e972cabe6888560a1445d0435caf6682879044ed2c17ef"]),
 "spell:bless":Object.freeze(["851feb288eefeb7c83dead220709537a9c7cc4779088087419cca72d39d72858","e450c185449bdec18ab6f00713e41905fc83765e04bf31ccdc3c40e030e59d0a"]),
 "spell:blindness-deafness":Object.freeze(["844aa968ea3b5920a02a2d5773d0aa034c271a093f04572fa75f32c8e67323d3","44a9adf3c942bb8dc3fe32735b989a1a3a4d29bdc9815a8218e2c568a20d9a0c"]),
 "spell:burning-hands":Object.freeze(["be495e6ca83ebf16abb3438f79f9f5e42f8627b449952f8722f16e1466b09479","fe2470f2e500fd573ef9279c5d8d514812ca7a9d1e3d87872516990a84a00acd"]),
 "spell:chill-touch":Object.freeze(["82c14936b0d2012e7c8d77fccf1029e82129a56c7eac467238089458915bd081","61960556d62a1b57000337fe0b06bf79b1b1189568402afa3f8439f45b44f96a"]),
 "spell:counterspell":Object.freeze(["8d158f33681914fa6077e3b0aed5587903251d023db4fe9562923e26db09c6f2","eab2856b75e372fb2b2b4ecc2037a5b10348067a944694b8fe89a93aa29c509f"]),
 "spell:cure-wounds":Object.freeze(["53a50133b57be165eea834e846fdcd3f82c38cfbda3fcfe84c9f23ba75031eab","06af82e06cb698aa29998d2fdfef2b72b5c1fc9f122008090400e6af22b33074"]),
 "spell:divine-smite":Object.freeze(["6585c5030e286f2d994ab11f6e570c75af7db72633dee074cc5a78e48fb82e3b","ce56947e873a679745219596d1e243462ab31801bea44805c1488156d32a944a"]),
 "spell:eldritch-blast":Object.freeze(["65e648f363c5c595be5397f71627a4620e8fa7d2bae2bf74d8d261ea53d9a19b","463be6ed72e837420a11189b5ccaddbcdadc23f348b4749d7f04a4407028031e"]),
 "spell:fire-bolt":Object.freeze(["631d6a9e004344736ce4c8f9693a849cab3dbcb526bb6f9ed9128938a69ab573","278de4b8cbcf0711ebccd31ec386399b7a743bea9c5820c7028d6b7c8ced90c1"]),
 "spell:fireball":Object.freeze(["9edb03c5efb2411c51634cb9399d4f2bcb02c522a9746ce2a0459e35275139e2","209262e7646c679cd6c6838a12739b44d467c3d9e8dd41ff7813f44f396e5eb4"]),
 "spell:guiding-bolt":Object.freeze(["678fbbf66bd3655047ac3aba301be0263c12c22699a232cc744b036e102ca7f8","7c1cc2bb45b3f98aefdf388b91c8383c531f6dbd4d22fe68660e140a308b594a"]),
 "spell:healing-word":Object.freeze(["73216b7a449668ba843a3c0880fe100e295551e8d8ed839c5d9ebc93418279bf","91932e3f4abc5bcb3fa840a2d514847ca34ec9be7fec11e08abd5c8d639ecc99"]),
 "spell:hold-monster":Object.freeze(["44c21fb425f936f7e2d627f528c99dc23991571a71b3daa0b133d8f77f6896a2","e89174e2e00430883e0eab4026eec0ad94cb20d45ef8475391085cba685ac74e"]),
 "spell:hold-person":Object.freeze(["a825a0f4a2c7d53fe97102c04d0385a48fe70dee52fe2221b36212a8f024deb1","f2ec4c6d5431de31292f1da025bdfcb2b6756b1f7ba3b9eed468fd65651bad8e"]),
 "spell:inflict-wounds":Object.freeze(["f698e7f2502f8e3725665ae58111533e4bd96157adae0b4993f266886b112d1c","fb7494312e554a95fe2e02dbeebbc68544a1c39452a482b2a5bab27fa86b6784"]),
 "spell:lightning-bolt":Object.freeze(["710134398bd44e8af14935abf181292cb7c1a7e75e03106e4c0255b195e48248","b57a39e5761cfbda9970e5f996cf83028471345b12af3d15154aad65d3942f64"]),
 "spell:magic-missile":Object.freeze(["b91d2cf1161e78734575d702d1a8289c9a246b1942a641d6f47788363ed1ab36","eedac7406f8f3bd62509213bbfdd39e44f2ef21ad8aeae228d45eafb23e77a74"]),
 "spell:mass-healing-word":Object.freeze(["92a79e5ecc63ec8127dc5dd699b6ec19196aff341d4f9e7357379acdece20e51","dc70adf837b9616b40da161bb98756965527eda1b88dc1e7a0adae55784a8306"]),
 "spell:poison-spray":Object.freeze(["a98ff1d2b5ce43660672e12b579ec357e06bf1b9e10f6755e6c8cb95ad2a3d84","2ee11fa004c53df89e40f04b3dd5cd1801538cd0ab5ecd1db3e5f141278a4707"]),
 "spell:ray-of-frost":Object.freeze(["720bdbd6218521a506c8ea88494417bddeb1e61c6ae51ddefe2342b032a16ed9","8b11b7cb0b88212b545eb3838ad93db1616bcf02a9aca24618d915c19abfe571"]),
 "spell:ray-of-sickness":Object.freeze(["4a80d363ffdc12279e13035d9edfdd4484b77ae59826d760e34632cd361fa2cd","530a49bf75310a739008d42f03c7d780a51bbea1c44e1217a4d0a3f8b514e267"]),
 "spell:sacred-flame":Object.freeze(["156a35ac1fa8d4d0fd8644bfff3ddb1eba3f32628b9fd49ccc6c9449b2693254","838cc6a54d24dbe2f8c06038e8fb20d1f6f966ec8027462864317891e2217627"]),
 "spell:shatter":Object.freeze(["3e9620d7b3b96b6739485a7ec7ebe3b5c08a21e7a48cb0651a12daaa60364e09","51d9fc70b9d7ede9d66fecba9180205741e68372b34ec6b128de96cb78b19673"]),
 "spell:shield":Object.freeze(["2a5f34120b23575dc8674f5efd8894180680d7f977d482df34cd7b57122dae55","256de2f9d2a403d91b63e1c7ccfe65d3e6b499e74a8eab8c1f65182c726fa68f"]),
 "spell:shield-of-faith":Object.freeze(["d58306756d0f88c89b56699c8008655059a869e4d195df4804718b924128fc8d","65ae3436eb28c1202e4581fce38d335b8498d53d7a767d938ced8d41079b36a7"]),
 "spell:spirit-guardians":Object.freeze(["d1406ee219490fb9efc3b01bbbe106290e04f15eda5aee4aaf41bf19a966cd22","034d59f3fc0087b8f5f71621a09ef810cf32eb8b061aee66cf3a2da252c00de2"]),
 "spell:thunderwave":Object.freeze(["20c54cd78d83cd985db00be9e49cd37a00172ea87d662740e23824d3f33cd119","94d07d2c4988bdb3571854f18a5d6b8e3ac9ae3ccb9f55d9040d760befd3f787"]),
 "spell:vicious-mockery":Object.freeze(["1e001e379ca2acae1343ee56f6d03074bb854ec3d3304474334b3e5d7892b391","f68a03afdc336649c97c4bea55646017ce4cd53b1e93cda555d9ef9d6d5b3d77"]),
 "weapon:dagger":Object.freeze(["28ddc2d4fb95d813a9cf65fe2610217688a8c0cbadc3ba042e4d5d2363dd3544","28ddc2d4fb95d813a9cf65fe2610217688a8c0cbadc3ba042e4d5d2363dd3544"]),
 "weapon:greataxe":Object.freeze(["dab821ed243a808bc400b9db2f2f210768a57de4f5d95a58e4d2d19ad0e40011","dab821ed243a808bc400b9db2f2f210768a57de4f5d95a58e4d2d19ad0e40011"]),
 "weapon:greatclub":Object.freeze(["361485bec03c0237914b74f1b91a0c2556334da67151da7f11539c74d5ca159a","361485bec03c0237914b74f1b91a0c2556334da67151da7f11539c74d5ca159a"]),
 "weapon:greatsword":Object.freeze(["b58f84d256cea94bc60adbb089e24a881928c982bae74c281f44d8d73abd6060","b58f84d256cea94bc60adbb089e24a881928c982bae74c281f44d8d73abd6060"]),
 "weapon:longbow":Object.freeze(["06fd780d2b8f7aea09c9ab6183a9c2ac946491d8f614e388589621ae7dbddae6","06fd780d2b8f7aea09c9ab6183a9c2ac946491d8f614e388589621ae7dbddae6"]),
 "weapon:longsword":Object.freeze(["96ba158a54e4c76c5fb7124e9397b5325bc91d8b916803729e4e8c32aeb36bb1","96ba158a54e4c76c5fb7124e9397b5325bc91d8b916803729e4e8c32aeb36bb1"]),
 "weapon:mace":Object.freeze(["9078047f8511936ee90a155dd8ad0b03c75b68234b3fa0cad88e38a098b19b81","9078047f8511936ee90a155dd8ad0b03c75b68234b3fa0cad88e38a098b19b81"]),
 "weapon:quarterstaff":Object.freeze(["1c67b9ecb15ce0eea5f11faf1ae095c07174a039a5f1d957314e9748fcd3036a","1c67b9ecb15ce0eea5f11faf1ae095c07174a039a5f1d957314e9748fcd3036a"]),
 "weapon:rapier":Object.freeze(["d9c0dca18d0a8f1bc76855655ef6d970fd0f08dc8ee477e57e20bb8deb0fe254","d9c0dca18d0a8f1bc76855655ef6d970fd0f08dc8ee477e57e20bb8deb0fe254"]),
 "weapon:shortbow":Object.freeze(["a64a9067ee571eaab285a4d429670ebd9e96711fa36df24f2ac7090106a83fdd","a64a9067ee571eaab285a4d429670ebd9e96711fa36df24f2ac7090106a83fdd"]),
 "weapon:shortsword":Object.freeze(["0da82304a88b7af4eec16d471e6a7be4052e5876dcaf162311f1276b811a8af6","0da82304a88b7af4eec16d471e6a7be4052e5876dcaf162311f1276b811a8af6"]),
 "weapon:sickle":Object.freeze(["cb1572ea59b421ddb83a2e6dabb9ecac8667792729ab4537889d51e296a722bf","cb1572ea59b421ddb83a2e6dabb9ecac8667792729ab4537889d51e296a722bf"]),
 "weapon:spear":Object.freeze(["02bc3a3f2aa64c1530e133f496065820c3b94b75ff8469e395c69a24568ed212","02bc3a3f2aa64c1530e133f496065820c3b94b75ff8469e395c69a24568ed212"]),
});
const projectionHash=record=>createHash('sha256').update(canonicalBookJson(canonicalBookProjection(record))).digest('hex');
const conflict=(key,column,cause)=>new Error(`CANONICAL_STORED_FACT_CONFLICT:${key}:${column}`,cause?{cause}:undefined);

/** Classify only the exact pinned old row and exact reviewed replacement.
 * Caller has already rejected untrusted bundles and source priorities. This
 * additionally verifies the entire stored row against its historical raw record.
 */
export function assertCanonicalBookV1ToV2Transition(row,record){
 const key=record.entity_key,pinned=projections[key];
 if(CANONICAL_BOOKS_SOURCE_SHA256!==CANONICAL_BOOKS_V1_TO_V2.toSourceSha256||!pinned||projectionHash(record)!==pinned[1])throw conflict(key,'transition_target');
 let previous;try{previous=JSON.parse(row.raw_json);}catch(error){throw conflict(key,'transition_raw_json',error);}
 if(!previous||typeof previous!=='object'||Array.isArray(previous)||previous.entity_key!==key)throw conflict(key,'transition_identity');
 assertCanonicalBookRow(row,previous);
 if(projectionHash(previous)!==pinned[0])throw conflict(key,'transition_v1_projection');
 return {entity_key:key,previousRecordHash:row.record_hash,newRecordHash:canonicalBookProjection(record).record_hash};
}
