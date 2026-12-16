import { prisma } from '../../config/db.js';

export interface RAGSearchResult {
  content: string;
  sourceName: string;
  crop: string[];
  topic: string;
  similarity: number;
}

export type Topic = 'pest' | 'fertilizer' | 'scheme';

/** Words farmers use for each crop: English, Telugu (in its script and in English letters) and Hindi. */
const CROP_WORDS: Record<string, string[]> = {
  Paddy: ['paddy', 'rice', 'vari', 'వరి', 'ధాన్యం', 'धान', 'चावल'],
  Cotton: ['cotton', 'pratti', 'పత్తి', 'कपास'],
  Chilli: ['chilli', 'chili', 'mirchi', 'mirapa', 'మిర్చి', 'మిరప', 'मिर्च'],
};

/** Words that show what the farmer is asking about. The English ones are also searched in the database. */
const TOPIC_WORDS: Record<Topic, string[]> = {
  pest: [
    'pest', 'disease', 'blight', 'curl', 'insect', 'spray', 'thrips', 'whitefly', 'mite', 'virus', 'yellow',
    'తెగులు', 'పురుగు', 'రోగం', 'ముడత', 'ముడుచు', 'మచ్చ', 'పిచికారీ', 'స్ప్రే', 'దోమ', 'పేను', 'పసుపు',
    'कीट', 'कीड़', 'रोग', 'बीमारी', 'छिड़काव', 'स्प्रे', 'मुड़', 'धब्ब', 'पीला', 'पीली',
  ],
  fertilizer: [
    'fertilizer', 'fertiliser', 'urea', 'dap', 'npk', 'potash', 'zinc', 'manure', 'nutrient',
    'ఎరువు', 'యూరియా', 'డీఏపీ', 'పొటాష్', 'జింక్', 'పోషక',
    'खाद', 'उर्वरक', 'यूरिया', 'डीएपी', 'पोटाश', 'जिंक', 'पोषक',
  ],
  scheme: [
    'scheme', 'subsidy', 'pm-kisan', 'pm kisan', 'pmfby', 'insurance', 'bima',
    'పథకం', 'పథకాలు', 'సబ్సిడీ', 'రాయితీ', 'బీమా',
    'योजना', 'सब्सिडी', 'अनुदान', 'बीमा',
  ],
};

const isEnglishWord = (w: string) => /^[a-z -]+$/.test(w);

/** The crops [text] names, as the knowledge base spells them. Short English-letter words must stand alone. */
export function cropsIn(text: string): string[] {
  const t = (text || '').toLowerCase();
  return Object.entries(CROP_WORDS)
    .filter(([, words]) => words.some((w) => (isEnglishWord(w) ? new RegExp(`(^|[^a-z])${w}`).test(t) : t.includes(w))))
    .map(([crop]) => crop);
}

/** What [text] asks about: pests and diseases, fertilizer, or government schemes. */
export function topicsIn(text: string): Topic[] {
  const t = (text || '').toLowerCase();
  return (Object.keys(TOPIC_WORDS) as Topic[]).filter((topic) =>
    TOPIC_WORDS[topic].some((w) => (isEnglishWord(w) ? new RegExp(`(^|[^a-z])${w}`).test(t) : t.includes(w)))
  );
}

/**
 * Verified farming knowledge for KM 360's answers. Only questions about pests and diseases, fertilizer
 * or schemes get any, and crop advice only for the crop asked about (or the farmer's main crop), so
 * small talk and other crops do not pay for text the AI does not need.
 */
export class RAGService {
  private static VERIFIED_KNOWLEDGE_CORPUS = [
    {
      crop: ['Paddy', 'Rice'],
      topic: 'Disease & Pest Management',
      about: 'pest' as Topic,
      source: 'ICAR-Indian Institute of Rice Research (IIRR) Handbook 2026',
      content: `Bacterial Leaf Blight (Xanthomonas oryzae pv. oryzae) causes water-soaked to yellowish stripes along leaf margins, gradually turning greyish-white. 
Management: Drain water from fields for 3-4 days. Do not apply top dressing of nitrogenous fertilizers. Spray Copper Oxychloride 50% WP @ 500 grams in 200 Litres of water per acre. For organic management, spray fresh cow dung extract (5%) or Pseudomonas fluorescens @ 10g/Litre.`,
    },
    {
      crop: ['Paddy', 'Rice'],
      topic: 'Fertilizer Schedule',
      about: 'fertilizer' as Topic,
      source: 'PJTSAU Package of Practices for Rice 2026',
      content: `Recommended NPK dosage for semi-dwarf rice varieties is 120:60:40 kg/ha (50 kg N, 25 kg P2O5, 17 kg K2O per acre). 
Application stages: Entire Phosphorus (DAP 50 kg/acre) applied as basal dose at puddling. Apply Nitrogen in 3 equal splits: 1/3 at basal, 1/3 at active tillering (20-25 DAT), and 1/3 at panicle initiation (45 DAT). Apply Potassium in two splits: half at basal and half at panicle initiation along with last nitrogen split. Zinc deficiency appears as rusty brown spots; apply Zinc Sulphate 21% @ 20 kg/acre once in 3 seasons.`,
    },
    {
      crop: ['Cotton'],
      topic: 'Disease & Pest Management',
      about: 'pest' as Topic,
      source: 'Central Institute for Cotton Research (CICR) Integrated Pest Management',
      content: `Cotton Leaf Curl Virus (CLCuV) and Sucking Pests (Thrips, Jassids, Whitefly): Sucking insects transmit viral leaf curl causing upward leaf cupping, thickened veins, and enations. 
Management: Install yellow sticky traps (10 per acre). Spray Flonicamid 50% WG @ 80g/acre or Diafenthiuron 50% WP @ 250g/acre. If whitefly population exceeds 6-8 per leaf, spray Pyriproxyfen 10% EC @ 400ml/acre. Organic: Spray 5% Neem Seed Kernel Extract (NSKE) or Neem oil 10,000 PPM @ 2ml/Litre.`,
    },
    {
      crop: ['Cotton'],
      topic: 'Fertilizer Schedule',
      about: 'fertilizer' as Topic,
      source: 'CICR Nagpur Soil Fertility Guidelines',
      content: `Recommended Fertilizer schedule for Bt Cotton under rainfed / irrigated conditions: 150:60:60 kg NPK per hectare (60 kg N, 25 kg P2O5, 25 kg K2O per acre).
Basal: 50 kg DAP + 20 kg Potash per acre. Vegetative (30-35 DAS): 35 kg Urea. Flowering & Boll formation (60-70 DAS): 35 kg Urea + 20 kg Potash. Give foliar spray of 19:19:19 (1%) or Potassium Nitrate 13:0:45 (1%) at peak boll development to prevent premature senescence.`,
    },
    {
      crop: ['Chilli'],
      topic: 'Disease & Pest Management',
      about: 'pest' as Topic,
      source: 'ANGRAU Horticulture Advisory Bulletin',
      content: `Chilli Leaf Curl (Murda Complex) caused by yellow mites and thrips: Downward leaf curling is caused by mites; upward curling is caused by thrips. 
Management: For thrips, spray Fipronil 5% SC @ 2ml/Litre or Spinetoram 11.7% SC @ 1ml/Litre. For mites, spray Spiromesifen 22.9% SC @ 1ml/Litre or Propargite 57% EC @ 2ml/Litre. Organic: Spray Agniastra or Verticillium lecanii @ 5g/Litre.`,
    },
    {
      crop: ['All Crops'],
      topic: 'Government Schemes & Subsidies',
      about: 'scheme' as Topic,
      source: 'Department of Agriculture & Farmers Welfare, Govt of India',
      content: `PM-KISAN: Financial benefit of Rs 6,000 per year in 3 equal installments of Rs 2,000 directly into Aadhaar-seeded bank accounts of landholder farmer families.
PM Krishi Sinchayee Yojana (PMKSY - Per Drop More Crop): 70% to 90% subsidy for small and marginal farmers on Micro-Irrigation (Drip and Sprinkler systems).
PMFBY (Pradhan Mantri Fasal Bima Yojana): Uniform premium of only 2% for all Kharif crops, 1.5% for Rabi crops, and 5% for annual commercial/horticultural crops against natural calamities.`,
    },
  ];

  /**
   * Knowledge about [query]: from the verified documents in the database when it has any, otherwise
   * from the built-in notes. At most 2. Understands Telugu, Hindi and English questions.
   * [cropHint] is the crop of the conversation (or the farmer's main crop) when the question names
   * none; [topicHint] the topic the typed understanding step found, for questions without topic words.
   */
  static async queryKnowledge(query: string, cropHint?: string, topicHint: Topic[] = []): Promise<RAGSearchResult[]> {
    const topics = [...new Set([...topicsIn(query), ...topicHint])];
    if (topics.length === 0) return [];
    const named = cropsIn(query);
    const crops = named.length ? named : cropsIn(cropHint || '');
    // Crop advice is never given for a crop nobody named; schemes are for everyone.
    const cropless = topics.every((t) => t === 'scheme');
    if (crops.length === 0 && !cropless) return [];

    try {
      const words = topics.flatMap((t) => TOPIC_WORDS[t].filter(isEnglishWord));
      const rows = await prisma.knowledgeChunk.findMany({
        where: {
          document: { isVerified: true, applicableCrops: { hasSome: [...crops, 'All Crops'] } },
          OR: words.map((w) => ({ content: { contains: w, mode: 'insensitive' as const } })),
        },
        select: { content: true, document: { select: { sourceName: true, applicableCrops: true } } },
        take: 2,
      });
      if (rows.length > 0) {
        return rows.map((r) => ({
          content: r.content,
          sourceName: r.document.sourceName,
          crop: r.document.applicableCrops,
          topic: topics.join(', '),
          similarity: 0.9,
        }));
      }
    } catch {
      // No database: the built-in notes below.
    }

    return this.VERIFIED_KNOWLEDGE_CORPUS
      .filter((item) => topics.includes(item.about))
      .filter((item) => item.crop.includes('All Crops') || item.crop.some((c) => crops.includes(c === 'Rice' ? 'Paddy' : c)))
      .slice(0, 2)
      .map((item) => ({
        content: item.content,
        sourceName: item.source,
        crop: item.crop,
        topic: item.topic,
        similarity: named.length || cropless ? 0.9 : 0.8,
      }));
  }
}
