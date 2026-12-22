/** Deterministic v5/v6 Russian speech preparation. Never modifies visible subtitles.
 * Pronunciations use the engine-neutral '+' stress notation in WorldManifest.
 * Direction metadata belongs to the avatar controller, not spoken text.
 */
export type RuTtsLexicon = Readonly<Record<string, string>>;
export interface RuTtsMetadata { emotions: string[]; voices: string[] }
const units = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const genitiveUnits = ['нуля', 'одного', 'двух', 'трёх', 'четырёх', 'пяти', 'шести', 'семи', 'восьми', 'девяти'];
const teens = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const genitiveTeens = ['десяти', 'одиннадцати', 'двенадцати', 'тринадцати', 'четырнадцати', 'пятнадцати', 'шестнадцати', 'семнадцати', 'восемнадцати', 'девятнадцати'];
const tens = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const genitiveTens = ['', '', 'двадцати', 'тридцати', 'сорока', 'пятидесяти', 'шестидесяти', 'семидесяти', 'восьмидесяти', 'девяноста'];
const hundreds = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
const genitiveHundreds = ['', 'ста', 'двухсот', 'трёхсот', 'четырёхсот', 'пятисот', 'шестисот', 'семисот', 'восьмисот', 'девятисот'];
const scales = [[], ['тысяча', 'тысячи', 'тысяч'], ['миллион', 'миллиона', 'миллионов'], ['миллиард', 'миллиарда', 'миллиардов'], ['триллион', 'триллиона', 'триллионов'], ['квадриллион', 'квадриллиона', 'квадриллионов']];
function pluralIndex(value: number): number { const tail = value % 100; return tail >= 11 && tail <= 14 ? 2 : value % 10 === 1 ? 0 : value % 10 >= 2 && value % 10 <= 4 ? 1 : 2; }
function groupWords(value: number, feminine: boolean, genitive: boolean): string[] {
 const words: string[] = [];
 if (value >= 100) words.push((genitive ? genitiveHundreds : hundreds)[Math.floor(value / 100)]);
 const tail = value % 100;
 if (tail >= 10 && tail < 20) words.push((genitive ? genitiveTeens : teens)[tail - 10]);
 else {
  if (tail >= 20) words.push((genitive ? genitiveTens : tens)[Math.floor(tail / 10)]);
  const unit = tail % 10;
  if (unit) words.push(feminine && unit === 1 ? genitive ? 'одной' : 'одна' : feminine && unit === 2 && !genitive ? 'две' : (genitive ? genitiveUnits : units)[unit]);
 }
 return words;
}
function numberWords(digits: string, genitive = false): string {
 const normalized = digits.replace(/^0+(?=\d)/u, '');
 // Huge identifiers are spoken digit by digit instead of unsafe Number coercion.
 if (normalized.length > 18) return [...normalized].map(digit => units[Number(digit)]).join(' ');
 if (/^0+$/u.test(normalized)) return genitive ? genitiveUnits[0] : units[0];
 const groups = normalized.match(/\d{1,3}(?=(?:\d{3})*$)/gu) ?? [];
 const words: string[] = [];
 for (let i = 0; i < groups.length; i++) {
  const value = Number(groups[i]), scale = groups.length - i - 1;
  if (!value) continue;
  words.push(...groupWords(value, scale === 1, genitive));
  if (scale) words.push(scales[scale][genitive ? pluralIndex(value) === 0 ? 1 : 2 : pluralIndex(value)]);
 }
 return words.join(' ');
}
function escaped(text: string): string { return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'); }
/** Validate optional public request lexicons without accepting arbitrary control markup. */
export function isRuTtsLexicon(value: unknown): value is RuTtsLexicon {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
 const entries = Object.entries(value);
 return entries.length <= 128 && entries.every(([name, pronunciation]) => name.length > 0 && name.length <= 160 && /\p{L}/u.test(name) && typeof pronunciation === 'string' && pronunciation.length > 0 && pronunciation.length <= 200 && /^[\p{L}\p{M}\p{N}\s+'’\-]+$/u.test(pronunciation));
}
export function prepareRuTTS(text: string, lexicon: RuTtsLexicon = {}): { text: string; metadata: RuTtsMetadata } {
 if (!isRuTtsLexicon(lexicon)) throw new TypeError('Invalid Russian pronunciation lexicon');
 const metadata: RuTtsMetadata = { emotions: [], voices: [] };
 let spoken = text.replace(/\[(emotion|voice)\s*:\s*([^\]]*)\]/giu, (_match, kind: string, value: string) => {
  const list = kind.toLowerCase() === 'emotion' ? metadata.emotions : metadata.voices;
  if (value.trim()) list.push(value.trim());
  return ' ';
 });
 spoken = spoken.replace(/[*`]/gu, '');
 // Process whole formulas before signed modifiers and standalone numbers.
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])(\d*)[dд](\d+)(?:\s*([+−-])\s*(\d+))?(?![\p{L}\p{N}_])/giu,
  (_match, countText: string, faces: string, sign: string | undefined, modifier: string | undefined) => {
   const count = countText || '1';
   const base = BigInt(count) === 1n && BigInt(faces) === 20n ? 'двадцатигра+нник' : `${numberWords(count)} ${['ку+бик', 'ку+бика', 'ку+биков'][pluralIndex(Number(BigInt(count) % 100n))]} на ${numberWords(faces)}`;
   return modifier === undefined ? base : `${base} ${sign === '+' ? 'плюс' : 'ми+нус'} ${numberWords(modifier)}`;
  });
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])(\d+)\s*\/\s*(\d+)\s*ХП(?![\p{L}\p{N}_])/giu, (_match, current: string, maximum: string) => `${numberWords(current)} из ${numberWords(maximum, true)} хито+в`);
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])КД\s*(\d+)(?![\p{L}\p{N}_])/giu, (_match, value: string) => `класс доспе+ха ${numberWords(value)}`);
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])СЛ\s*(\d+)(?![\p{L}\p{N}_])/giu, (_match, value: string) => `сло+жность ${numberWords(value)}`);
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])БМ\s*\+\s*(\d+)(?![\p{L}\p{N}_])/giu, (_match, value: string) => `бо+нус мастерства+ плюс ${numberWords(value)}`);
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])(КД|СЛ|ХП|БМ)(?![\p{L}\p{N}_])/gu, (_match, term: string) => ({ КД: 'класс доспе+ха', СЛ: 'сло+жность', ХП: 'хи+ты', БМ: 'бо+нус мастерства+' })[term]!);
 spoken = spoken.replace(/\+\s*(\d+)/gu, (_match, value: string) => `плюс ${numberWords(value)}`).replace(/[−-]\s*(\d+)/gu, (_match, value: string) => `ми+нус ${numberWords(value)}`);
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])(\d+)\s*\/\s*(\d+)(?![\p{L}\p{N}_])/gu, (_match, a: string, b: string) => `${numberWords(a)} из ${numberWords(b, true)}`);
 spoken = spoken.replace(/(?<![\p{L}\p{N}_])\d+(?![\p{L}\p{N}_])/gu, number => numberWords(number));
 // One longest-first pass avoids partial names, regex injection and re-stressing.
 const names = Object.keys(lexicon).sort((a, b) => b.length - a.length);
 if (names.length) {
  const lookup = new Map(names.map(name => [name.toLocaleLowerCase('ru-RU'), lexicon[name]]));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_+])(?:${names.map(escaped).join('|')})(?![\\p{L}\\p{N}_+])`, 'giu');
  spoken = spoken.replace(pattern, name => lookup.get(name.toLocaleLowerCase('ru-RU'))!);
 }
 return { text: spoken.replace(/\s+/gu, ' ').trim(), metadata };
}
export function normalizeForRuTTS(text: string, lexicon: RuTtsLexicon = {}): string { return prepareRuTTS(text, lexicon).text; }
