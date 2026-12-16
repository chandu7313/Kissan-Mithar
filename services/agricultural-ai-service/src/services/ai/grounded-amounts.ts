/**
 * KM 360 may give an amount of a fertilizer or chemical (kilos, grams, litres, millilitres, bags,
 * percent) only when that amount is written in the verified notes, a tool result or the farmer's own
 * words. This finds the amounts in a reply that are not, in Telugu, Hindi or English, in digits or in
 * words. An amount said for a product must be written for that same product: "25 kg P2O5" in a note
 * does not back "25 kilos of urea".
 */

type Measure = 'mass' | 'volume' | 'bag' | 'percent';

export interface Amount {
  /** In grams, millilitres, bags or percent. */
  value: number;
  measure: Measure;
  /** As written, e.g. "25 కిలోల". */
  text: string;
  /** Products it is for: named in its clause, else named earlier (for a dose unit). Empty when none is. */
  products: string[];
  /** Whether a reply may give it only from a source: a dose, not water, seed, a yield or a price. */
  checked: boolean;
  /** Its sentence, as sentencesOf() splits the text. */
  sentence: number;
}

/** Said in place of the first sentence that gave an amount nothing backs. */
export const NO_CHECKED_AMOUNT: Record<string, string> = {
  en: 'I do not have a checked amount for this. Please ask your nearest agriculture officer (AEO) or Krishi Vigyan Kendra how much to use.',
  te: 'దీనికి సరిచూసిన మోతాదు నా దగ్గర లేదు. ఎంత వాడాలో మీ దగ్గరలోని వ్యవసాయ అధికారిని లేదా కృషి విజ్ఞాన కేంద్రాన్ని అడగండి.',
  hi: 'इसकी जाँची हुई मात्रा मेरे पास नहीं है। कितना इस्तेमाल करें, यह अपने नज़दीकी कृषि अधिकारी या कृषि विज्ञान केंद्र से पूछिए।',
  kn: 'ಇದಕ್ಕೆ ಪರಿಶೀಲಿಸಿದ ಪ್ರಮಾಣ ನನ್ನ ಬಳಿ ಇಲ್ಲ. ಎಷ್ಟು ಬಳಸಬೇಕು ಎಂದು ನಿಮ್ಮ ಹತ್ತಿರದ ಕೃಷಿ ಅಧಿಕಾರಿ ಅಥವಾ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರವನ್ನು ಕೇಳಿ.',
};

// Hindi patterns are written without nukta: the text is read with its nuktas removed.

/** [unit words, measure, size in grams or millilitres, a dose unit (it may be for a product named earlier)]. */
const UNITS: Array<[RegExp, Measure, number, boolean]> = [
  [/^(?:mg|milligrams?|మిల్లీగ్రా\S*|मिलीग्राम)$/iu, 'mass', 0.001, true],
  [/^(?:g|gm|gms|grams?|grammes?|గ్రాము\S*|గ్రాం|గ్రా|ग्राम)$/iu, 'mass', 1, true],
  [/^(?:kg|kgs|kilos?|kilograms?|కిలో(?!మీ)\S*|కేజీ\S*|किलो(?!मी)\S*|केजी)$/iu, 'mass', 1000, true],
  [/^(?:quintals?|qtls?|క్వింట\S*|क्विंटल\S*)$/iu, 'mass', 100_000, false],
  [/^(?:tonnes?|tons?|టన్ను\S*|టన్|टन)$/iu, 'mass', 1_000_000, false],
  [/^(?:ml|mls|millilit(?:re|er)s?|మిల్లీ(?:లీట\S*)?|मिली(?:लीटर\S*)?|एमएल)$/iu, 'volume', 1, true],
  [/^(?:l|ltrs?|lit(?:re|er)s?|లీట\S*|लीटर\S*)$/iu, 'volume', 1000, true],
  [/^(?:bags?|బస్తా\S*|సంచి|సంచు\S*|बोरी\S*|बोरा|बोरे|बैग)$/iu, 'bag', 1, true],
  [/^(?:%|percent|శాతం\S*|प्रतिशत|फीसदी)$/iu, 'percent', 1, false],
];

const NUMBER_WORDS: Record<string, number> = {
  'సున్నా': 0, 'ఒక': 1, 'ఒకటి': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4, 'ఐదు': 5, 'అయిదు': 5, 'ఆరు': 6, 'ఏడు': 7,
  'ఎనిమిది': 8, 'తొమ్మిది': 9, 'పది': 10, 'పదకొండు': 11, 'పన్నెండు': 12, 'పదమూడు': 13, 'పద్నాలుగు': 14,
  'పదిహేను': 15, 'పదహారు': 16, 'పదిహేడు': 17, 'పద్దెనిమిది': 18, 'పందొమ్మిది': 19, 'పంతొమ్మిది': 19,
  'ఇరవై': 20, 'ముప్పై': 30, 'ముప్ఫై': 30, 'నలభై': 40, 'నలబై': 40, 'యాభై': 50, 'ఏభై': 50, 'యాబై': 50, 'అరవై': 60,
  'డెబ్బై': 70, 'డెబ్భై': 70, 'ఎనభై': 80, 'ఎనబై': 80, 'తొంభై': 90, 'తొంబై': 90, 'అర': 0.5, 'పావు': 0.25, 'ముప్పావు': 0.75,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8,
  'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15, 'पन्द्रह': 15, 'सोलह': 16,
  'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20, 'पच्चीस': 25, 'तीस': 30, 'पैंतीस': 35, 'चालीस': 40,
  'पैंतालीस': 45, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'पचहत्तर': 75, 'अस्सी': 80, 'नब्बे': 90,
  'आधा': 0.5, 'आधी': 0.5, 'आधे': 0.5, 'डेढ': 1.5, 'ढाई': 2.5, 'पाव': 0.25,
  'zero': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9,
  'ten': 10, 'eleven': 11, 'twelve': 12, 'thirteen': 13, 'fourteen': 14, 'fifteen': 15, 'sixteen': 16,
  'seventeen': 17, 'eighteen': 18, 'nineteen': 19, 'twenty': 20, 'thirty': 30, 'forty': 40, 'fifty': 50,
  'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90, 'half': 0.5, 'quarter': 0.25,
};
const NUMBERS = new Map(Object.entries(NUMBER_WORDS).map(([w, v]) => [w.normalize('NFC'), v]));
const HUNDRED = /^(?:వంద\S*|నూరు|నూట|सौ|hundreds?)$/iu;
const THOUSAND = /^(?:వెయ్యి|వేల\S*|हजार|thousands?)$/iu;
const POINT = /^(?:పాయింట్|పాయింటు|दशमलव|पॉइंट|point)$/iu;
/** "20 నుంచి 25 కిలోలు", "20-25 kg": both numbers are amounts. */
const RANGE = /^(?:-|–|to|నుంచి|నుండి|से)$/iu;
const FILLER = /^(?:of|the|का|की|के)$/iu;

/** Fertilizers, nutrients and chemicals, as KM 360 and the notes write them. */
const PRODUCTS: Array<[string, RegExp]> = [
  ['urea', /urea|యూరియ|यूरिया/iu],
  ['dap', /\bdap\b|ammonium phosphate|డీ\.?\s?ఏ\.?\s?పీ|డి\.?\s?ఎ\.?\s?పి|डी\.?\s?ए\.?\s?पी/iu],
  ['potash', /potash|\bmop\b|muriate|పొటాష్|పోటాష్|పొటాస్|पोटाश|एम\.?\s?ओ\.?\s?पी/iu],
  ['ssp', /\bssp\b|super ?phosphate|సూపర్ ?ఫా|सुपर ?फ|सिंगल सुपर/iu],
  ['npk', /\bnpk\b|complex fertili|కాంప్లెక్స్|ఎన్\.?\s?పీ\.?\s?కే|एनपीके|कॉम्प्लेक्स/iu],
  ['zinc', /zinc|జింక్|जिंक|जस्ता/iu],
  ['gypsum', /gypsum|జిప్సం|జిప్సమ్|जिप्सम/iu],
  ['sulphur', /sulphur|sulfur|సల్ఫర్|గంధకం|सल्फर|गंधक/iu],
  ['boron', /boron|borax|బోరాన్|బోరాక్స్|బొరాక్స్|बोरॉन|बोरान|बोरेक्स|सुहागा/iu],
  ['nitrogen', /[nN]itrogen|నత్రజని|నైట్రోజన్|नाइट्रोजन|नत्रजन|(?<![\p{L}\p{N}])N(?![\p{L}\p{N}])/u],
  ['phosphorus', /phosphorus|p2o5|భాస్వరం|ఫాస్ఫరస్|फास्फोरस|फॉस्फोरस/iu],
  ['potassium', /potassium|k2o|పొటాషియం|पोटैशियम|पोटेशियम/iu],
  ['neem', /neem|nske|azadirachtin|వేప|నీమ్|नीम/iu],
  ['fipronil', /fipronil|ఫిప్రో|ఫైప్రో|फिप्रो/iu],
  ['spinetoram', /spinetoram|స్పైన[ెి]?టో|స్పిన[ెి]?టో|स्पिने?टो|स्पाइने?टो/iu],
  ['spinosad', /spinosad|స్పైనోసా|స్పినోసా|स्पिनोसै|स्पाइनोसै/iu],
  ['spiromesifen', /spiromesifen|స్పైరోమె|స్పిరోమె|स्पाइरोमे|स्पिरोमे/iu],
  ['propargite', /propargite|ప్రొపార్గై|ప్రోపార్గై|प्रोपरगा|प्रोपार्गा/iu],
  ['flonicamid', /flonicamid|ఫ్లోనిక|ఫ్లొనిక|फ्लोनिक/iu],
  ['diafenthiuron', /diafenthiuron|డయాఫెం|డయాఫెన్|డైఫెన్|डायफे|डायाफे/iu],
  ['pyriproxyfen', /pyriproxyfen|పైరిప్రా|పైరిప్రో|पायरीप्रो|पाइरीप्रो|पायरीप्रॉ/iu],
  ['imidacloprid', /imidacloprid|ఇమిడాక్లో|ఇమిడక్లో|इमिडाक्लो/iu],
  ['thiamethoxam', /thiamethoxam|థయామెథా|థయోమెథా|థియామెథా|థైయామెథా|थायमेथो|थियामेथो/iu],
  ['acetamiprid', /acetamiprid|ఎసిటామి|అసిటామి|ఎసెటామి|एसिटामि|ऐसिटामि/iu],
  ['chlorpyrifos', /chlorpyri|క్లోర[్ి]‌?పై|क्लोरपा|क्लोरोपा/iu],
  ['emamectin', /emamectin|ఎమామెక్|ఇమామెక్|इमामेक्|एमामेक्/iu],
  ['chlorantraniliprole', /chlorantraniliprole|coragen|క్లోరాంట్ర|క్లోరాన్ట్ర|క్లోరంట్ర|కోరాజెన్|क्लोरान्ट्र|क्लोरएंट्र|कोराजन/iu],
  ['profenofos', /profenofos|ప్రొఫెనో|ప్రోఫెనో|प्रोफेनो/iu],
  ['dimethoate', /dimethoate|rogor|డైమిథో|డైమెథో|రోగార్|डाइमेथो|डायमिथो|रोगर/iu],
  ['monocrotophos', /monocrotophos|మోనోక్రో|మోనోక్రొ|मोनोक्रो/iu],
  ['cartap', /cartap|కార్టాప్|कारटैप|कार्टाप/iu],
  ['buprofezin', /buprofezin|బుప్రోఫె|బుప్రొఫె|ब्यूप्रोफे|बुप्रोफे/iu],
  ['pymetrozine', /pymetrozine|పైమెట్రో|पाइमेट्रो/iu],
  ['copper', /copper|blitox|కాపర్|कॉपर|कापर/iu],
  ['mancozeb', /mancozeb|మాంకోజె|మ్యాంకోజె|మాంకొజె|मैंकोजे|मैन्कोजे/iu],
  ['carbendazim', /carbendazim|bavistin|కార్బెండ|బావిస్టి|कार्बेन्डा|कार्बेंडा|बाविस्टि/iu],
  ['tricyclazole', /tricyclazole|ట్రైసైక్ల|ट्राइसाइक्ला/iu],
  ['hexaconazole', /hexaconazole|హెక్సాకొన|హెక్సాకోన|हेक्साकोना/iu],
  ['propiconazole', /propiconazole|ప్రొపికొన|ప్రోపికోన|प्रोपिकोना/iu],
  ['glyphosate', /glyphosate|గ్లైఫో|గ్లైఫొ|ग्लाइफो/iu],
  ['pretilachlor', /pretilachlor|ప్రెటిలాక్లో|प्रेटिलाक्लो/iu],
  ['butachlor', /butachlor|బ్యుటాక్లో|బుటాక్లో|ब्यूटाक्लो/iu],
  ['pendimethalin', /pendimethalin|పెండిమిథ|పెండిమెథ|पेंडीमेथ|पेंडिमेथ/iu],
  ['atrazine', /atrazine|అట్రాజి|ఆట్రాజి|एट्राजी/iu],
  ['pseudomonas', /pseudomonas|సూడోమోనా|स्यूडोमोना|सूडोमोना/iu],
  ['trichoderma', /trichoderma|ట్రైకోడెర్మ|ట్రైకొడెర్మ|ट्राइकोडर्म/iu],
  ['verticillium', /verticillium|వర్టిసిలి|वर्टिसिलि/iu],
];

/** A clause about a fertilizer or chemical without naming one ("3 కిలోల మందు"). */
const DOSE_WORD = /fertili[sz]er|manure|pesticide|insecticide|fungicide|herbicide|weedicide|chemical|spray|ఎరువ|మందు|పిచికారీ|స్ప్రే|రసాయన|खाद|उर्वरक|दवा|कीटनाशक|फफूंदनाशक|खरपतवारनाशक|छिडकाव|स्प्रे|रसायन/iu;
/** A clause about seed, yield, selling or a subsidy: its kilos are not a dose of what was named before. */
const NOT_DOSE = /విత్త|దిగుబడ|ధాన్య|అమ్మా|అమ్మడ|అమ్ము|అమ్మే|సబ్సిడ|రాయితీ|बीज|उपज|पैदावार|अनाज|बेच|सब्सिडी|अनुदान|seed|yield|harvest|sell|subsid/iu;
/** What an amount is of, when it is not a dose: the water or tank a chemical goes into, seed, yield, a price. */
const NOT_DOSE_NEXT = /^(?:నీర|నీట|నీళ|ట్యాంక|టాంక|డబ్బా|స్ప్రేయర|ద్రావణ|విత్త|దిగుబడ|ధాన్య|గింజ|సబ్సిడ|రాయితీ|ధర|पानी|टंकी|टैंक|स्प्रेयर|घोल|बीज|उपज|पैदावार|अनाज|सब्सिडी|अनुदान|water|tank|sprayer|solution|seed|yield|harvest|produce|grain|subsid|price)/iu;
/** Prices are checked by the prompt, not here. */
const PRICE = /₹|(?<!\p{L})rs\.?\s?\d|rupee|రూపాయ|(?<![\p{L}\p{M}])రూ\.|ధర|ఖరీదు|రేటు|रुपय|रुपए|रुपये|(?<![\p{L}\p{M}])रु\.|दाम|कीमत|भाव|price|cost/iu;

const ABBREVIATIONS: Array<[RegExp, string]> = ([
  ['మి\\.\\s?గ్రా\\.?', 'మిల్లీగ్రాము'], ['మి\\.\\s?లీ\\.?', 'మిల్లీలీటర్'], ['కి\\.\\s?గ్రా\\.?', 'కిలో'], ['గ్రా\\.', 'గ్రాము'], ['లీ\\.', 'లీటర్'],
  ['मि\\.\\s?ग्रा\\.?', 'मिलीग्राम'], ['मि\\.\\s?ली\\.?', 'मिली'], ['कि\\.\\s?ग्रा\\.?', 'किलो'], ['ग्रा\\.', 'ग्राम'], ['ली\\.', 'लीटर'],
] as const).map(([abbreviation, word]) => [new RegExp(`(?<![\\p{L}\\p{M}])${abbreviation}`, 'gu'), word]);

const CLAUSE_BREAK = /[,;:+]|\s(?:or|and(?!\s+a\s+half)|లేదా|మరియు|या|और|अथवा|तथा)\s/iu;
const TOKEN = /\d+(?:\.\d+)?|%|[-–]|[\p{L}\p{M}‌‍]+/gu;

/** The sentences of [text]. Dots inside abbreviations (మి.లీ., e.g.) and numbers (2.5) do not end one. */
export function sentencesOf(text: string): string[] {
  return (text || '')
    .replace(/(?:[\p{L}\p{M}]{1,4}\.){2,}/gu, (m) => m.replace(/\./g, '․'))
    .split(/(?<=[.!?।॥])\s+|\n+/u)
    .map((s) => s.replace(/․/g, '.').trim())
    .filter(Boolean);
}

/** A sentence as the parser reads it: plain digits, no thousands commas or nuktas, units spelled out, grades hidden. */
function forParsing(sentence: string): string {
  let t = sentence
    .normalize('NFC')
    .replace(/़/g, '')
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[౦-౯]/g, (d) => String(d.charCodeAt(0) - 0xc66))
    .replace(/(\d),(?=\d{2,3}(?!\d))/g, '$1')
    // 120:60:40, 19:19:19 and 18-46-0 are fertilizer grades, not amounts.
    .replace(/\d+(?:\s*:\s*\d+)+|\d+(?:-\d+){2,}/g, ' grade ')
    .replace(/([a-z])-(?=[a-z])/gi, '$1 ');
  for (const [abbreviation, word] of ABBREVIATIONS) t = t.replace(abbreviation, ` ${word} `);
  return t;
}

function wordValue(word: string): number | undefined {
  const value = NUMBERS.get(word.toLowerCase());
  if (value !== undefined) return value;
  // రెండున్నర, ఒకటిన్నర: and a half.
  const whole = word.endsWith('న్నర') ? NUMBERS.get(word.slice(0, -'న్నర'.length)) : undefined;
  return whole === undefined ? undefined : whole + 0.5;
}

const isNumberWord = (w: string) => wordValue(w) !== undefined || HUNDRED.test(w) || THOUSAND.test(w) || POINT.test(w);

/** "ఇరవై ఐదు" 25, "రెండు వందల యాభై" 250, "పదకొండు పాయింట్ ఏడు" 11.7, "ఒక ఇరవై" (about twenty) 20. */
function wordsValue(words: string[]): number | undefined {
  let total = 0, current = 0, decimals = '', point = false, seen = false;
  for (const w of words) {
    if (POINT.test(w)) { point = true; continue; }
    if (HUNDRED.test(w)) { current = (current || 1) * 100; seen = true; continue; }
    if (THOUSAND.test(w)) { total += (current || 1) * 1000; current = 0; seen = true; continue; }
    const v = wordValue(w);
    if (v === undefined) return undefined;
    seen = true;
    if (point) { decimals += String(v); continue; }
    // "ఒక ఇరవై" (about twenty) or "दो तीन" (two or three): keep the later number.
    const fits = v < 10 ? current % 10 === 0 : v < 100 ? current % 100 === 0 : current === 0;
    if (!fits) { total = 0; current = 0; }
    current += v;
  }
  if (!seen) return undefined;
  return decimals ? Number(`${total + current}.${decimals}`) : total + current;
}

/** The number that ends at tokens[last]: digits, or number words. */
function numberEndingAt(tokens: string[], last: number): { value: number; text: string; start: number } | undefined {
  if (last < 0) return undefined;
  if (/^\d/.test(tokens[last])) return { value: Number(tokens[last]), text: tokens[last], start: last };
  let start = last + 1;
  while (start > 0 && isNumberWord(tokens[start - 1])) start--;
  const words = tokens.slice(start, last + 1);
  const value = words.length ? wordsValue(words) : undefined;
  return value === undefined ? undefined : { value, text: words.join(' '), start };
}

/** The number just before the unit at tokens[unit], and the first number of a range ("20 నుంచి 25 కిలోలు"). */
function numbersBefore(tokens: string[], unit: number): Array<{ value: number; text: string }> {
  const found: Array<{ value: number; text: string }> = [];
  let last = unit - 1;
  while (found.length < 2) {
    const n = numberEndingAt(tokens, last);
    if (!n) break;
    found.push(n);
    if (!RANGE.test(tokens[n.start - 1] || '')) break;
    last = n.start - 2;
  }
  return found;
}

const productsIn = (clause: string) => PRODUCTS.filter(([, pattern]) => pattern.test(clause)).map(([name]) => name);

/** Every amount with a unit in [text], with the products it is for. */
export function amountsIn(text: string): Amount[] {
  const found: Amount[] = [];
  let earlier: string[] = [];
  sentencesOf(text).forEach((sentence, index) => {
    for (const clause of forParsing(sentence).split(CLAUSE_BREAK)) {
      if (!clause) continue;
      const named = productsIn(clause);
      // A dose with no product beside it is for the one named before ("యూరియా వేయండి. ఎకరానికి 25 కిలోలు చాలు."),
      // unless the clause is about seed, yield, selling or a subsidy.
      const before = NOT_DOSE.test(clause) ? [] : earlier;
      const priced = PRICE.test(clause);
      const generic = DOSE_WORD.test(clause);
      const tokens = clause.match(TOKEN) || [];
      tokens.forEach((token, i) => {
        const unit = UNITS.find(([pattern]) => pattern.test(token));
        if (!unit) return;
        const [, measure, size, dose] = unit;
        const next = FILLER.test(tokens[i + 1] || '') ? tokens[i + 2] : tokens[i + 1];
        const notDose = priced || (next !== undefined && NOT_DOSE_NEXT.test(next));
        const products = named.length ? named : dose ? before : [];
        const checked = !notDose && (named.length > 0 || (dose && (before.length > 0 || generic)));
        for (const n of numbersBefore(tokens, i)) {
          found.push({ value: n.value * size, measure, text: `${n.text} ${token}`, products, checked, sentence: index });
        }
      });
      if (named.length) earlier = named;
    }
  });
  return found;
}

function sameAmount(a: Amount, b: Amount): boolean {
  if (a.measure !== b.measure) return false;
  // Kilos and litres may be rounded the way people say them (65.2 kg as 65); bags and percent are exact.
  const slack = a.measure === 'mass' || a.measure === 'volume' ? 0.05 : 1e-9;
  return Math.abs(a.value - b.value) <= slack * Math.max(a.value, b.value);
}

/** The doses in [reply] that [sources] do not give: the same amount, for the same product when one is named. */
export function ungroundedAmounts(reply: string, sources: string): Amount[] {
  const known = amountsIn(sources);
  return amountsIn(reply).filter((a) => a.checked && !known.some((k) =>
    sameAmount(a, k) && (a.products.length === 0 || a.products.some((p) => k.products.includes(p)))));
}

/** [reply] without the sentences that give [amounts]; the first of them becomes a pointer to the agriculture officer. */
export function withoutAmounts(reply: string, amounts: Amount[], languageCode: string): string {
  const cut = new Set(amounts.map((a) => a.sentence));
  const first = Math.min(...cut);
  return sentencesOf(reply)
    .map((s, i) => (!cut.has(i) ? s : i === first ? NO_CHECKED_AMOUNT[languageCode] || NO_CHECKED_AMOUNT.en : ''))
    .filter(Boolean)
    .join(' ');
}

/** "25 కిలోల (urea)", for logs and for asking the AI to leave it out. */
export const describeAmount = (a: Amount) => `${a.text}${a.products.length ? ` (${a.products.join(', ')})` : ''}`;
