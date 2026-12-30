/**
 * Hebrew counts agree with the noun's gender: "שני מוצרים" (masculine), "שתי חבילות" (feminine),
 * "חבילה אחת", never "2 מוצרים", "1 פריטים" or "שני חבילות". Used on app strings with counts and on
 * the assistant's answers. Same method as Trip Flights, with shopping words. Only nouns in the table
 * are touched, so "יום שני" stays as it is.
 */
type G = 'f' | 'm';
/** plural -> [singular, gender] */
const NOUNS: Record<string, [string, G]> = {
  מוצרים: ['מוצר', 'm'], פריטים: ['פריט', 'm'], סניפים: ['סניף', 'm'], סופרים: ['סופר', 'm'], בקבוקים: ['בקבוק', 'm'], קרטונים: ['קרטון', 'm'],
  גביעים: ['גביע', 'm'], ימים: ['יום', 'm'], סועדים: ['סועד', 'm'], אנשים: ['אדם', 'm'], לימונים: ['לימון', 'm'], מלפפונים: ['מלפפון', 'm'], בצלים: ['בצל', 'm'],
  חבילות: ['חבילה', 'f'], רשתות: ['רשת', 'f'], רשימות: ['רשימה', 'f'], שאלות: ['שאלה', 'f'], יחידות: ['יחידה', 'f'], שקיות: ['שקית', 'f'], קופסאות: ['קופסה', 'f'],
  פחיות: ['פחית', 'f'], ביצים: ['ביצה', 'f'], עגבניות: ['עגבנייה', 'f'], בננות: ['בננה', 'f'], כיכרות: ['כיכר', 'f'], תבניות: ['תבנית', 'f'], מנות: ['מנה', 'f'],
  ירידות: ['ירידה', 'f'], דקות: ['דקה', 'f'],
};
/** Number words before a noun: [masculine, feminine]. */
const WORDS: [string, string][] = [
  ['שני', 'שתי'], ['שלושה', 'שלוש'], ['ארבעה', 'ארבע'], ['חמישה', 'חמש'], ['שישה', 'שש'],
  ['שבעה', 'שבע'], ['שמונה', 'שמונה'], ['תשעה', 'תשע'], ['עשרה', 'עשר'],
];
const ALL = new Map<string, [string, string]>(WORDS.flatMap((w) => [[w[0], w], [w[1], w]] as [string, [string, string]][]));
const longest = (words: Iterable<string>) => [...words].sort((a, b) => b.length - a.length).join('|');
const nouns = longest(Object.keys(NOUNS));
const START = '(^|[\\s("\'״׳\\-–—:,>])';
const PREFIX = '([ולבכמהש]?)';
const END = '(?=$|[^\\u05D0-\\u05EA])';
const digits = new RegExp(`${START}([12]) (ה?)(${nouns})${END}`, 'g');
const written = new RegExp(`${START}${PREFIX}(${longest(ALL.keys())}) (ה?)(${nouns})${END}`, 'g');
const GENDER = new Map(Object.values(NOUNS));
const single = new RegExp(`${START}${PREFIX}(${longest(GENDER.keys())}) (אחד|אחת)${END}`, 'g');

const one = (noun: string) => `${noun} ${GENDER.get(noun) === 'f' ? 'אחת' : 'אחד'}`;

export function heAgree(text: string): string {
  return text
    .replace(digits, (all, pre: string, n: string, the: string, noun: string) => {
      const [singular, g] = NOUNS[noun];
      if (n === '1') return the ? all : `${pre}${one(singular)}`;
      return `${pre}${g === 'f' ? 'שתי' : 'שני'} ${the}${noun}`;
    })
    .replace(written, (_all, pre: string, glue: string, word: string, the: string, noun: string) => {
      const [m, f] = ALL.get(word) as [string, string];
      return `${pre}${glue}${NOUNS[noun][1] === 'f' ? f : m} ${the}${noun}`;
    })
    .replace(single, (_all, pre: string, glue: string, noun: string) => `${pre}${glue}${one(noun)}`);
}

/** "1 items" -> "1 item". */
export const enAgree = (text: string): string => text.replace(/(^|[^\d.,])1 (item|product|chain|question)s\b/g, '$11 $2');

/** Keeps "₪4.00–₪5.20" or "+₪3.00" in reading order inside Hebrew text. */
export const ltr = (text: string): string => `\u2066${text}\u2069`;
