/**
 * How KM 360 says farming terms aloud. Only the text sent to the voice changes; the chat still shows
 * "50 kg DAP". English letters in a Telugu or Hindi sentence are otherwise read the English way
 * ("kay-gee"), or skipped.
 *
 * To add a word: put it in the language's list below. Rules run in order, so compound units
 * ("kg/acre") come before single ones ("kg"). Each rule is tested in test/pronunciation.test.ts.
 */
export type SpokenLanguage = 'te' | 'hi';

type Rule = [RegExp, string];

/** A unit right after a number: "50 kg", "50kg", "2.5 L". */
const afterNumber = (unit: string) => new RegExp(`(\\d)\\s*(?:${unit})(?![\\p{L}\\d])`, 'giu');
/** A whole word written in English letters: "DAP" but not "DAPTO". */
const word = (w: string) => new RegExp(`(?<![\\p{L}\\d])(?:${w})(?![\\p{L}\\d])`, 'giu');

export const PRONUNCIATION: Record<SpokenLanguage, Rule[]> = {
  te: [
    [afterNumber('kgs?\\s*/\\s*acre|kilos?\\s*/\\s*acre|kgs?\\s+per\\s+acre'), '$1 కిలోలు ఎకరాకు'],
    [afterNumber('ml\\s*/\\s*(?:l|litre|liter)'), '$1 మిల్లీలీటర్లు లీటరుకు'],
    [afterNumber('g\\s*/\\s*(?:l|litre|liter)|gms?\\s*/\\s*(?:l|litre|liter)'), '$1 గ్రాములు లీటరుకు'],
    [afterNumber('kgs?|kilos?|kilograms?'), '$1 కిలోలు'],
    [afterNumber('gms?|grams?|g'), '$1 గ్రాములు'],
    [afterNumber('ml'), '$1 మిల్లీలీటర్లు'],
    [afterNumber('litres?|liters?|ltrs?|l'), '$1 లీటర్లు'],
    [afterNumber('acres?'), '$1 ఎకరాలు'],
    [afterNumber('hectares?|ha'), '$1 హెక్టార్లు'],
    [afterNumber('quintals?|qtls?'), '$1 క్వింటాళ్లు'],
    [afterNumber('°\\s*c|degrees?'), '$1 డిగ్రీలు'],
    [afterNumber('mm'), '$1 మిల్లీమీటర్లు'],
    [afterNumber('km'), '$1 కిలోమీటర్లు'],
    [/(\d)\s*%/g, '$1 శాతం'],
    [/(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d+)?)/gi, '$1 రూపాయలు'],
    [word('per\\s+acre|/\\s*acre'), 'ఎకరాకు'],
    [word('DAP'), 'డీఏపీ'],
    [word('NPK'), 'ఎన్‌పీకే'],
    [word('SSP'), 'ఎస్‌ఎస్‌పీ'],
    [word('MOP'), 'ఎంఓపీ'],
    [word('KVK'), 'కేవీకే'],
    [word('AEO'), 'ఏఈఓ'],
    [word('MSP'), 'ఎంఎస్‌పీ'],
    [word('IMD'), 'ఐఎండీ'],
    [word('PM[\\s-]?KISAN'), 'పీఎం కిసాన్'],
    [word('urea'), 'యూరియా'],
    [word('potash'), 'పొటాష్'],
    [word('zinc'), 'జింక్'],
    [word('gypsum'), 'జిప్సం'],
    [word('neem\\s+oil'), 'వేప నూనె'],
    [word('drip'), 'డ్రిప్'],
    [word('sprinkler'), 'స్ప్రింక్లర్'],
    [word('tractor'), 'ట్రాక్టర్'],
    [word('drone'), 'డ్రోన్'],
  ],
  hi: [
    [afterNumber('kgs?\\s*/\\s*acre|kilos?\\s*/\\s*acre|kgs?\\s+per\\s+acre'), '$1 किलो प्रति एकड़'],
    [afterNumber('ml\\s*/\\s*(?:l|litre|liter)'), '$1 मिलीलीटर प्रति लीटर'],
    [afterNumber('kgs?|kilos?|kilograms?'), '$1 किलो'],
    [afterNumber('gms?|grams?|g'), '$1 ग्राम'],
    [afterNumber('ml'), '$1 मिलीलीटर'],
    [afterNumber('litres?|liters?|ltrs?|l'), '$1 लीटर'],
    [afterNumber('acres?'), '$1 एकड़'],
    [afterNumber('hectares?|ha'), '$1 हेक्टेयर'],
    [afterNumber('quintals?|qtls?'), '$1 क्विंटल'],
    [afterNumber('°\\s*c|degrees?'), '$1 डिग्री'],
    [afterNumber('mm'), '$1 मिलीमीटर'],
    [/(\d)\s*%/g, '$1 प्रतिशत'],
    [/(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d+)?)/gi, '$1 रुपये'],
    [word('per\\s+acre|/\\s*acre'), 'प्रति एकड़'],
    [word('DAP'), 'डीएपी'],
    [word('NPK'), 'एनपीके'],
    [word('KVK'), 'केवीके'],
    [word('MSP'), 'एमएसपी'],
    [word('PM[\\s-]?KISAN'), 'पीएम किसान'],
    [word('urea'), 'यूरिया'],
  ],
};

/** The language of [text] by its script: Telugu or Hindi letters, otherwise none. */
export function spokenLanguageOf(text: string): SpokenLanguage | undefined {
  const telugu = (text.match(/[ఀ-౿]/g) || []).length;
  const hindi = (text.match(/[ऀ-ॿ]/g) || []).length;
  if (!telugu && !hindi) return undefined;
  return telugu >= hindi ? 'te' : 'hi';
}

/**
 * [text] as it should be said aloud: farming terms and units in the sentence's own language, and
 * no thousands commas ("1,500" is said as one number). English sentences are left as they are.
 */
export function forSpeech(text: string, lang: SpokenLanguage | undefined = spokenLanguageOf(text)): string {
  let t = text.replace(/(\d),(?=\d{2,3}\b)/g, '$1');
  if (!lang) return t;
  for (const [pattern, said] of PRONUNCIATION[lang]) t = t.replace(pattern, said);
  return t.replace(/[ \t]{2,}/g, ' ');
}
