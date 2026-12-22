/** Static tabletop UI only. Server-authored names, narration and logs remain server text.
 * Named arguments are returned as plain text; each renderer owns its HTML escaping.
 * Keys and parameter casing follow the owner's Unreal String Table guide.
 */
import entries from './ui.generated.js'

for(const pair of Object.values(entries)){
 for(const text of pair)if(typeof text!=='string'){Object.freeze(text.forms);Object.freeze(text)}
 Object.freeze(pair)
}
Object.freeze(entries)
export const TABLE_TEXT_KEYS=Object.freeze(Object.keys(entries))
export const TABLE_TEXT_CATALOG=Object.freeze(Object.fromEntries(['ru-RU','en-US'].map((locale,index)=>[
 locale,Object.freeze(Object.fromEntries(TABLE_TEXT_KEYS.map(key=>[key,entries[key][index]])))
])))
const pluralRules=Object.freeze({'ru-RU':new Intl.PluralRules('ru-RU'),'en-US':new Intl.PluralRules('en-US')})
const numbers=Object.freeze({'ru-RU':new Intl.NumberFormat('ru-RU'),'en-US':new Intl.NumberFormat('en-US')})
function supportedLocale(locale){
 if(!Object.hasOwn(TABLE_TEXT_CATALOG,locale))throw new RangeError(`Unsupported UI locale: ${String(locale)}`)
 return locale
}
/** Format one static label. Missing arguments and unsupported identities fail explicitly. */
export function tableText(locale,key,args={}){
 const culture=supportedLocale(locale),catalog=TABLE_TEXT_CATALOG[culture]
 if(!Object.hasOwn(catalog,key))throw new RangeError(`Unknown tabletop UI key: ${String(key)}`)
 if(!args||typeof args!=='object'||Array.isArray(args))throw new TypeError('UI arguments must be a named object')
 let template=catalog[key]
 if(typeof template!=='string'){
  const count=Object.hasOwn(args,template.argument)?args[template.argument]:undefined
  if(typeof count!=='number'||!Number.isFinite(count)||count<0)throw new TypeError(`UI ${key} requires nonnegative numeric ${template.argument}`)
  template=(count===0&&Object.hasOwn(template.forms,'zero'))?template.forms.zero:(template.forms[pluralRules[culture].select(count)]??template.forms.other)
 }
 return template.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g,(_token,name)=>{
  if(!Object.hasOwn(args,name)||!['string','number'].includes(typeof args[name])||typeof args[name]==='number'&&!Number.isFinite(args[name]))throw new TypeError(`UI ${key} requires argument ${name}`)
  return typeof args[name]==='number'?numbers[culture].format(args[name]):args[name]
 })
}
