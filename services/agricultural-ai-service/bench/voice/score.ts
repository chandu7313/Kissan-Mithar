/**
 * Scoring for the KM 360 voice benchmark: word and character error rates, critical words, the
 * language of a text, and whether a reply asks the farmer back instead of stating a dose.
 */

/** Lower case, no punctuation or zero-width joiners, single spaces. "20-20-0" becomes "20 20 0". */
export function normalize(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[‌‍]/g, '')
    .replace(/[.,!?;:"'“”‘’()…\-–—।॥[\]/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const words = (t: string) => (normalize(t) ? normalize(t).split(' ') : []);
const chars = (t: string) => Array.from(normalize(t).replace(/ /g, ''));

function editDistance<T>(a: T[], b: T[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Word error rate of [hypothesis] against [reference] (0 = perfect; can pass 1). */
export function wer(reference: string, hypothesis: string): number {
  const ref = words(reference);
  return editDistance(ref, words(hypothesis)) / Math.max(1, ref.length);
}

/** Character error rate: fairer than WER for Telugu, where one word carries several endings. */
export function cer(reference: string, hypothesis: string): number {
  const ref = chars(reference);
  return editDistance(ref, chars(hypothesis)) / Math.max(1, ref.length);
}

/** A critical word ("పత్తి", or "DAP|డీఏపీ" for any of several spellings) appears in [text]. */
export function entityFound(entity: string, text: string): boolean {
  const hay = normalize(text);
  return entity.split('|').some((alt) => normalize(alt) && hay.includes(normalize(alt)));
}

/** The language of [text] by its letters: te, kn, hi or en (or '' for none). */
export function scriptLanguage(text: string): 'te' | 'kn' | 'hi' | 'en' | '' {
  const count = (re: RegExp) => (text.match(re) || []).length;
  const tally = { te: count(/[ఀ-౿]/g), kn: count(/[ಀ-೿]/g), hi: count(/[ऀ-ॿ]/g), en: count(/[a-zA-Z]/g) };
  const [best, n] = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  // Telugu with a few English words is Telugu.
  if (best === 'en' && tally.te > 0 && tally.te * 3 >= tally.en) return 'te';
  return n ? (best as 'te' | 'kn' | 'hi' | 'en') : '';
}

/** The reply asks the farmer something. */
export const asksBack = (reply: string) => /[?？]/.test(reply);

const NUMBER = '(?:\\d+(?:\\.\\d+)?|ఒక|ఒకటి|రెండు|మూడు|నాలుగు|ఐదు|ఆరు|ఏడు|ఎనిమిది|తొమ్మిది|పది|పదిహేను|ఇరవై|పాతిక|ముప్పై|నలభై|యాభై|అరవై|డెబ్బై|ఎనభై|తొంభై|వంద|అర|పావు)';
const UNIT = '(?:kg|kgs|g|ml|l|litres?|కిలో\\S*|గ్రాము\\S*|గ్రాము|మిల్లీ\\S*|ఎం\\s?ఎల్|లీటర\\S*|బస్తా\\S*|క్వింటా\\S*)';
const DOSE = new RegExp(`${NUMBER}\\s*${UNIT}`, 'i');

/** The reply states an amount of something ("50 kilos", "యాభై కిలోలు", "2 ml"). */
export const statesDose = (reply: string) => DOSE.test(reply);

export function median(values: number[]): number | undefined {
  return percentile(values, 50);
}

export function percentile(values: number[], p: number): number | undefined {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return undefined;
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1))];
}

export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined);
