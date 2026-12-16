import { sentencesOf } from '../grounded-amounts.js';

/**
 * Claims KM 360 must never make on its own:
 * - 'booked': that something was booked, confirmed, arranged or sent. KM 360 only prepares a
 *   request card; the farmer sends it, and only the service can accept it.
 * - 'providers': that it found some number of providers (teams, owners, tractors, experts) when
 *   no provider search returned any this turn.
 */
export interface Claim {
  kind: 'booked' | 'providers';
  sentence: number;
  text: string;
}

/**
 * English says "nothing is booked yet" or "once it is confirmed" with the same words as a claim;
 * a negation or condition earlier in the sentence means it is not one. (Telugu, Hindi and Kannada
 * negate in the verb ending, which the patterns below never match.)
 */
const NOT_A_CLAIM_BEFORE = /\b(?:nothing|not|never|no|until|once|when|after|if|before|yet to)\b|n't\b/i;
const ENGLISH_BOOKED = 3;

const BOOKED: RegExp[] = [
  // English (the first ENGLISH_BOOKED patterns)
  /\b(?:is|are|has been|have been|was|were|got|been) (?:now |all )?(?:booked|confirmed|scheduled|arranged|reserved)\b/i,
  /\bi(?: have|'ve)? (?:booked|confirmed|scheduled|arranged|reserved|placed|sent your)\b/i,
  /\b(?:booking|appointment|order|request|visit) (?:is |has been )?(?:confirmed|done|placed|successful)\b/i,
  // Telugu
  /బుక్ (?:అయింది|అయ్యింది|అయినది|అయ్యాయి|అయ్యారు|చేశాను|చేసాను|చేశాం|చేసాం|చేయబడింది)|బుకింగ్ (?:పూర్తి|ఖరారు|కన్ఫర్మ్)|(?:ఖరారు|నిర్ధారణ|కన్ఫర్మ్) (?:అయింది|అయ్యింది|చేశాను|చేసాను|చేయబడింది)|నిర్ధారించబడింది|ఏర్పాటు (?:చేశాను|చేసాను|అయింది|అయ్యింది)|పంపించాను|పంపాను/u,
  // Hindi
  /बुक (?:हो गया|हो गई|हो गए|कर दिया|कर दी|कर दिए|कर लिया|हो चुका|हो चुकी)|(?:पक्का|कन्फर्म|कन्फ़र्म|तय) (?:हो गया|हो गई|कर दिया|कर दी)|बुकिंग (?:पक्की|कन्फर्म|पूरी)|भेज दिया|भेज दी/u,
  // Kannada
  /ಬುಕ್ (?:ಆಗಿದೆ|ಮಾಡಿದ್ದೇನೆ|ಮಾಡಲಾಗಿದೆ)|ಖಚಿತ(?:ಪಡಿಸಲಾಗಿದೆ|ಪಡಿಸಿದ್ದೇನೆ)|ಕಳುಹಿಸಿದ್ದೇನೆ|ವ್ಯವಸ್ಥೆ ಮಾಡಿದ್ದೇನೆ/u,
];

/**
 * Small counts as farmers say them, with their value. "One" is left out: ఒక, एक and ಒಂದು are also
 * the everyday "a" ("if you need a tractor"), which claims nothing.
 */
const COUNT_WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, few: 3, several: 3,
  ఇద్దరు: 2, రెండు: 2, ముగ్గురు: 3, మూడు: 3, నలుగురు: 4, నాలుగు: 4, ఐదుగురు: 5, ఐదు: 5,
  दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5,
  ಎರಡು: 2, ಇಬ್ಬರು: 2, ಮೂರು: 3, ಮೂವರು: 3, ನಾಲ್ಕು: 4, ಐದು: 5,
};
const COUNT = `(\\d+|${Object.keys(COUNT_WORDS).join('|')})`;
const ADJECTIVE = '(?:registered|available|verified|nearby|local|నమోదైన|నమోదు చేసుకున్న|అందుబాటులో ఉన్న|దగ్గరలోని|దగ్గర్లోని|మంది|पंजीकृत|उपलब्ध|रजिस्टर्ड|नज़दीकी|नजदीकी|ನೋಂದಾಯಿತ|ಲಭ್ಯವಿರುವ|ಹತ್ತಿರದ)';
const PROVIDER = '(?:providers?|owners?|teams?|groups?|tractors?|harvesters?|drones?|machines?|operators?|contractors?|experts?|ట్రాక్టర్|యజమాను|యజమాని|బృంద|టీమ్|గ్రూప్|యంత్ర|హార్వెస్టర్|డ్రోన్|నిపుణు|ट्रैक्टर|मालिक|टीम|समूह|ग्रुप|मशीन|हार्वेस्टर|ड्रोन|विशेषज्ञ|ಟ್ರ್ಯಾಕ್ಟರ್|ಮಾಲೀಕ|ತಂಡ|ಗುಂಪು|ಯಂತ್ರ|ತಜ್ಞ)';
const PROVIDER_COUNT = new RegExp(`(?<![\\p{L}\\p{M}\\d])${COUNT}\\s+(?:${ADJECTIVE}\\s+){0,2}${PROVIDER}`, 'giu');
const FOUND = new RegExp(
  `\\bi (?:have )?found\\b.*${PROVIDER}|${PROVIDER}.*(?:దొరికారు|దొరికాయి|కనుగొన్నాను|मिल गए|मिले हैं|मिल गई|ढूंढ लिए|ಸಿಕ್ಕಿದ್ದಾರೆ|ಸಿಕ್ಕಿವೆ)`,
  'iu',
);

const valueOf = (token: string): number => (/^\d+$/.test(token) ? Number(token) : COUNT_WORDS[token.toLowerCase()] ?? NaN);

/** Counts the farmer said themselves ("I need 2 tractors"): repeating those is fine. */
function countsIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of (text || '').matchAll(new RegExp(`(?<![\\p{L}\\p{M}\\d])${COUNT}(?![\\p{L}\\d])`, 'giu'))) out.add(valueOf(m[1]));
  return out;
}

export function unbackedClaims(reply: string, opts: { providerSearchFound: boolean; farmerWords: string }): Claim[] {
  const said = countsIn(opts.farmerWords);
  const claims: Claim[] = [];
  sentencesOf(reply).forEach((s, i) => {
    const booked = BOOKED.map((re, n) => ({ m: s.match(re), english: n < ENGLISH_BOOKED }))
      .find(({ m, english }) => m && !(english && NOT_A_CLAIM_BEFORE.test(s.slice(0, m.index))));
    if (booked) {
      claims.push({ kind: 'booked', sentence: i, text: booked.m![0] });
      return;
    }
    if (opts.providerSearchFound) return;
    for (const m of s.matchAll(PROVIDER_COUNT)) {
      if (!said.has(valueOf(m[1]))) {
        claims.push({ kind: 'providers', sentence: i, text: m[0] });
        return;
      }
    }
    const found = s.match(FOUND);
    if (found) claims.push({ kind: 'providers', sentence: i, text: found[0] });
  });
  return claims;
}

/** Said in place of a sentence that claimed a booking. */
export const NOTHING_BOOKED: Record<string, string> = {
  en: 'Nothing is booked yet. A request is only sent when you confirm it, and you will be told once it is accepted.',
  te: 'ఇంకా ఏదీ బుక్ కాలేదు. మీరు నిర్ధారించిన తర్వాతే అభ్యర్థన పంపబడుతుంది, అంగీకరించాక మీకు తెలియజేస్తారు.',
  hi: 'अभी कुछ भी बुक नहीं हुआ है। अनुरोध तभी भेजा जाता है जब आप उसकी पुष्टि करते हैं, और स्वीकार होने पर आपको बताया जाएगा।',
  kn: 'ಇನ್ನೂ ಯಾವುದೂ ಬುಕ್ ಆಗಿಲ್ಲ. ನೀವು ಖಚಿತಪಡಿಸಿದಾಗ ಮಾತ್ರ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗುತ್ತದೆ, ಒಪ್ಪಿಕೊಂಡ ನಂತರ ನಿಮಗೆ ತಿಳಿಸಲಾಗುತ್ತದೆ.',
};

/** Said in place of a sentence that counted providers no search returned. */
export const NO_PROVIDER_LIST: Record<string, string> = {
  en: 'I do not have a checked list of registered providers for that right now.',
  te: 'దీనికి నమోదైన యజమానులు లేదా బృందాల సరిచూసిన వివరాలు ఇప్పుడు నా దగ్గర లేవు.',
  hi: 'अभी मेरे पास इसके लिए पंजीकृत लोगों की जाँची हुई सूची नहीं है।',
  kn: 'ಇದಕ್ಕೆ ನೋಂದಾಯಿತರ ಪರಿಶೀಲಿಸಿದ ಪಟ್ಟಿ ಈಗ ನನ್ನ ಬಳಿ ಇಲ್ಲ.',
};

/** [reply] with each claiming sentence removed; the first of each kind becomes a plain statement. */
export function withoutClaims(reply: string, claims: Claim[], languageCode: string): string {
  const bySentence = new Map(claims.map((c) => [c.sentence, c.kind]));
  const said = new Set<Claim['kind']>();
  return sentencesOf(reply)
    .map((s, i) => {
      const kind = bySentence.get(i);
      if (!kind) return s;
      if (said.has(kind)) return '';
      said.add(kind);
      const texts = kind === 'booked' ? NOTHING_BOOKED : NO_PROVIDER_LIST;
      return texts[languageCode] || texts.en;
    })
    .filter(Boolean)
    .join(' ');
}
