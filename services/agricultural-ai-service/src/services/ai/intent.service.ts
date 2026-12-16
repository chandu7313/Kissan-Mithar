export type LangCode = 'te' | 'kn' | 'hi' | 'en';
export const SUPPORTED_LANGUAGES: LangCode[] = ['te', 'kn', 'hi', 'en'];
export const LANGUAGE_NAMES: Record<LangCode, string> = { te: 'Telugu', kn: 'Kannada', hi: 'Hindi', en: 'English' };
export const LANGUAGE_SCRIPTS: Record<LangCode, string> = {
  te: 'Telugu script', kn: 'Kannada script', hi: 'Devanagari script', en: 'English',
};

/** A supported language code, or undefined ('te-IN' -> 'te'). */
export const normalizeLanguage = (code?: string | null): LangCode | undefined => {
  const c = (code || '').toLowerCase().slice(0, 2) as LangCode;
  return SUPPORTED_LANGUAGES.includes(c) ? c : undefined;
};

export interface DetectedIntentResult {
  intent: string;
  languageCode: LangCode;
  confidence: number;
  extractedEntities: Record<string, any>;
}

/** Common words of each language written in English letters. Matched as whole words only. */
const ROMAN_WORDS: Record<Exclude<LangCode, 'en'>, string[]> = {
  te: [
    'kavali', 'undi', 'unnayi', 'cheyali', 'emi', 'enti', 'ela', 'elaa', 'naaku', 'naa', 'maa', 'panta', 'pantaki',
    'thota', 'akulu', 'pasupu', 'tegulu', 'dhara', 'entha', 'coolilu', 'kooli', 'repu', 'eeroju', 'ivala',
    'bhoomi', 'eruvulu', 'eruvu', 'chettu', 'varsham', 'mandu', 'neellu', 'neeru', 'pettali', 'vari', 'pratti',
    'mirapa', 'cheppandi', 'ledu', 'avunu', 'andi', 'garu', 'enduku', 'eppudu', 'ekkada',
  ],
  kn: [
    'beku', 'illa', 'ide', 'yenu', 'enu', 'hege', 'heege', 'nanna', 'namma', 'bele', 'gobbara', 'hola', 'gida',
    'ele', 'yaavaga', 'yelli', 'maadabeku', 'maadali', 'neeru', 'roga', 'kelasa', 'raitha',
    'heli', 'swalpa', 'tumba', 'chennagide', 'gottilla', 'houdu',
  ],
  hi: [
    'chahiye', 'hai', 'hain', 'kaise', 'kya', 'mujhe', 'mera', 'meri', 'mere', 'fasal', 'khet', 'kisaan', 'kisan',
    'patte', 'peela', 'peeli', 'rog', 'bhav', 'kitna', 'kitni', 'majdoor', 'kal', 'aaj', 'zameen', 'khad',
    'barish', 'dawai', 'karna', 'karen', 'kab', 'kaun', 'nahi', 'nahin', 'batao', 'bataiye', 'paani', 'beej',
  ],
};
const ROMAN_SETS = Object.fromEntries(
  Object.entries(ROMAN_WORDS).map(([k, words]) => [k, new Set(words.map((w) => w.toLowerCase()))])
) as Record<Exclude<LangCode, 'en'>, Set<string>>;

export class IntentService {
  /**
   * The language a message is written in: native script first (Telugu, Kannada, Devanagari),
   * then common Telugu / Kannada / Hindi words typed in English letters, else English.
   */
  static detectLanguage(text: string): LangCode {
    return this.resolveReplyLanguage(text).code;
  }

  /**
   * Which language to answer in. Telugu, Kannada or Hindi words decide (a Telugu question gets a
   * Telugu answer even if the app is set to English). An English sentence is answered in KM 360's
   * language (Telugu unless the farmer chose English), as many farmers type or speak English to it.
   * When the message gives no clue (empty, a photo, "ok", a number) that language decides too, and
   * `sure` is false.
   */
  static resolveReplyLanguage(text: string, appLanguage?: string | null): { code: LangCode; sure: boolean } {
    const fallback = normalizeLanguage(appLanguage) || 'en';
    if (!text || !text.trim()) return { code: fallback, sure: false };

    // 1. Native script: count letters per script, the most used wins.
    const counts: Record<Exclude<LangCode, 'en'>, number> = {
      te: (text.match(/[\u0C00-\u0C7F]/g) || []).length,
      kn: (text.match(/[\u0C80-\u0CFF]/g) || []).length,
      hi: (text.match(/[\u0900-\u097F]/g) || []).length,
    };
    const bestScript = (Object.entries(counts) as Array<[LangCode, number]>).sort((a, b) => b[1] - a[1])[0];
    if (bestScript[1] > 0) return { code: bestScript[0], sure: true };

    // 2. Telugu / Kannada / Hindi in English letters (whole words, so "problem" is not Telugu "em").
    const words = text.toLowerCase().match(/[a-z]+/g) || [];
    const hits = (Object.keys(ROMAN_SETS) as Array<Exclude<LangCode, 'en'>>)
      .map((lang) => [lang, words.filter((w) => ROMAN_SETS[lang].has(w)).length] as const)
      .sort((a, b) => b[1] - a[1]);
    if (hits[0][1] > 0 && hits[0][1] > hits[1][1]) return { code: hits[0][0], sure: true };
    if (hits[0][1] > 0) return { code: hits.some(([l, n]) => l === fallback && n === hits[0][1]) ? fallback : hits[0][0], sure: false };

    // 3. A real English sentence: answered in KM 360's language.
    if (words.length >= 3) return { code: fallback, sure: true };
    return { code: words.length > 0 && fallback === 'en' ? 'en' : fallback, sure: false };
  }

  /**
   * Classifies agricultural user intent and extracts parameters
   */
  static classifyIntent(text: string): DetectedIntentResult {
    const lang = this.detectLanguage(text);
    const lower = text.toLowerCase();
    const entities: Record<string, any> = {};

    // Check for crop mentions
    const crops = ['paddy', 'cotton', 'chilli', 'tomato', 'mango', 'groundnut', 'maize', 'rice', 'wheat', 'vari', 'pratti', 'mirapa'];
    for (const crop of crops) {
      // Whole words only: a plain substring test matched "rice" inside "price" and "vari" inside "various".
      if (new RegExp(`(^|[^a-z])${crop}($|[^a-z])`).test(lower)) {
        entities.crop = crop;
        break;
      }
    }

    // 1. Disease & Pest Diagnosis
    if (
      lower.includes('disease') || lower.includes('pest') || lower.includes('insect') ||
      lower.includes('yellow') || lower.includes('blight') || lower.includes('rot') ||
      lower.includes('tegulu') || lower.includes('purugu') || lower.includes('roga') ||
      lower.includes('keeda') || lower.includes('peela') || lower.includes('marakalu')
    ) {
      return {
        intent: 'DISEASE_DIAGNOSIS',
        languageCode: lang,
        confidence: 0.92,
        extractedEntities: entities,
      };
    }

    // 2. Fertilizer & Nutrients
    if (
      lower.includes('fertilizer') || lower.includes('urea') || lower.includes('dap') ||
      lower.includes('npk') || lower.includes('potash') || lower.includes('eruvulu') ||
      lower.includes('khad') || lower.includes('nutrient') || lower.includes('dosage')
    ) {
      return {
        intent: 'FERTILIZER_GUIDE',
        languageCode: lang,
        confidence: 0.90,
        extractedEntities: entities,
      };
    }

    // 3. Mandi Prices
    if (
      lower.includes('mandi') || lower.includes('market') || lower.includes('price') ||
      lower.includes('rate') || lower.includes('dhara') || lower.includes('bhav') ||
      lower.includes('entha') || lower.includes('kitna')
    ) {
      return {
        intent: 'MANDI_PRICE',
        languageCode: lang,
        confidence: 0.95,
        extractedEntities: entities,
      };
    }

    // 4. Weather & Rain
    if (
      lower.includes('weather') || lower.includes('rain') || lower.includes('temperature') ||
      lower.includes('forecast') || lower.includes('varsham') || lower.includes('barish') ||
      lower.includes('toofan') || lower.includes('cyclone')
    ) {
      return {
        intent: 'WEATHER_INQUIRY',
        languageCode: lang,
        confidence: 0.94,
        extractedEntities: entities,
      };
    }

    // 5. Machinery Booking
    if (
      lower.includes('tractor') || lower.includes('drone') || lower.includes('harvester') ||
      lower.includes('rotavator') || lower.includes('plough') || lower.includes('machinery') ||
      lower.includes('rent') || lower.includes('spray machine')
    ) {
      return {
        intent: 'MACHINERY_BOOKING',
        languageCode: lang,
        confidence: 0.91,
        extractedEntities: entities,
      };
    }

    // 6. Labour Booking
    if (
      lower.includes('labour') || lower.includes('cooli') || lower.includes('majdoor') ||
      lower.includes('worker') || lower.includes('transplanting') || lower.includes('weeding') ||
      lower.includes('harvesting labour')
    ) {
      return {
        intent: 'LABOUR_BOOKING',
        languageCode: lang,
        confidence: 0.91,
        extractedEntities: entities,
      };
    }

    // 7. Commerce / Buying
    if (
      lower.includes('buy') || lower.includes('order') || lower.includes('kavali') ||
      lower.includes('chahiye') || lower.includes('pampinchu') || lower.includes('cart') ||
      lower.includes('purchase') || lower.includes('shop')
    ) {
      return {
        intent: 'COMMERCE_SEARCH',
        languageCode: lang,
        confidence: 0.88,
        extractedEntities: entities,
      };
    }

    // Default: General Farm Advisory
    return {
      intent: 'GENERAL_FARM_INQUIRY',
      languageCode: lang,
      confidence: 0.75,
      extractedEntities: entities,
    };
  }
}
