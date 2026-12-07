// ----------------------------------------------------------------------------
// Rule-based reading of a farmer's chat messages, used only when no LLM is
// available. It picks which KM 360 ML model a question is for and pulls the
// numbers the farmer actually typed (e.g. "N 90 P 42 K 43 pH 6.5"). It never
// fills in a value the farmer did not give; the tools ask for what is missing.
// ----------------------------------------------------------------------------

export type MlToolName =
  | 'ml_predict_disease'
  | 'ml_recommend_crop'
  | 'ml_predict_yield'
  | 'ml_recommend_irrigation'
  | 'ml_recommend_fertilizer'
  | 'ml_analyze_soil';

export interface FarmInputs {
  N?: number;
  P?: number;
  K?: number;
  ph?: number;
  temperature?: number;
  humidity?: number;
  rainfall?: number;
  ec?: number;
  organicCarbon?: number;
  acres?: number;
  fertilizerKgPerAcre?: number;
  soilMoisture?: number;
  crop?: string;
  stage?: string;
  soilType?: string;
  irrigationType?: string;
  season?: string;
}

// Checked in this order: the first match wins.
const ML_INTENTS: Array<[MlToolName, RegExp]> = [
  ['ml_predict_disease', /disease|\bpests?\b|insect|\bbugs?\b|\bspots?\b|blight|\bwilt|\brot\b|leaf curl|yellow(ing)? leaves|keed[ae]|\brog\b|tegulu|purugu|తెగులు|పురుగు|रोग|कीट/],
  ['ml_recommend_crop', /which crop|what crop|best crop|crop (recommend|suggest)|recommend (a |me a )?crop|suggest (a |me a )?crop|what (should|can|to) (i )?(grow|plant|sow)|ఏ పంట|e panta|ye panta|कौन सी फसल|kaun ?si fasal/],
  ['ml_predict_yield', /\byield|how much (will|can) i (get|harvest)|harvest (estimate|prediction)|digubadi|దిగుబడి|उपज|paidavar/],
  ['ml_recommend_irrigation', /irrigat|when (should i |to )?water|how much water|water (my|the) (crop|field|farm)|neeru|నీరు|sinchai|सिंचाई|पानी/],
  ['ml_recommend_fertilizer', /fertili[sz]er|\burea\b|\bdap\b|potash|\bnpk\b|eruvu|ఎరువు|\bkhad\b|खाद/],
  ['ml_analyze_soil', /soil (test|health|analysis|report|card)|analy[sz]e (my )?soil|మట్టి|मिट्टी/],
];

export function detectMlIntent(text: string): MlToolName | undefined {
  const lower = text.toLowerCase();
  return ML_INTENTS.find(([, re]) => re.test(lower))?.[0];
}

const NUM = '(\\d+(?:\\.\\d+)?)';
const SEP = '\\s*(?:[:=-]|is|of)?\\s*';

function firstNumber(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return Number(m[1]);
  }
  return undefined;
}

// Crops farmers commonly name, whether or not every KM 360 model covers them. Reading the name
// matters even for crops without a model: otherwise the tools would fall back to the profile crop
// and answer about a different crop. The models themselves refuse crops they do not cover.
const CROPS: Array<[RegExp, string]> = [
  [/\b(paddy|rice|vari|dhaan?)\b|వరి|धान/, 'Paddy'],
  [/\b(cotton|pratti|kapas)\b|పత్తి|कपास/, 'Cotton'],
  [/\b(chill?ies|chill?i|mirapa|mirchi)\b|మిరప|मिर्च/, 'Chilli'],
  [/\b(maize|corn|makka|mokkajonna)\b|మొక్కజొన్న|मक्का/, 'Maize'],
  [/\b(groundnut|peanut|verusenaga|moongphali)\b|వేరుశనగ|मूंगफली/, 'Groundnut'],
  [/\b(red ?gram|pigeon ?pea|tur|toor|arhar|kandi|kandulu)\b|కంది|अरहर|तुअर/, 'Red Gram'],
  [/\b(black ?gram|urad|minumulu|minumu)\b|మినుము|उड़द/, 'Black Gram'],
  [/\b(green ?gram|moong|mung|pesalu|pesara)\b|పెసర|मूंग(?!फली)/, 'Green Gram'],
  [/\b(bengal ?gram|chick ?peas?|chana|senagalu|senaga)\b|శనగ|चना/, 'Bengal Gram'],
  [/\b(sugar ?cane|cheruku|ganna)\b|చెరకు|गन्ना/, 'Sugarcane'],
  [/\btomato(es)?\b|టమాటా|टमाटर/, 'Tomato'],
  [/\b(brinjal|eggplant|baingan|vankaya)\b|వంకాయ|बैंगन/, 'Brinjal'],
  [/\b(onions?|pyaz|ullipaya|ulligadda)\b|ఉల్లి|प्याज/, 'Onion'],
  [/\b(potato(es)?|aloo|alugadda|bangaladumpa)\b|బంగాళాదుంప|आलू/, 'Potato'],
  [/\b(okra|bhindi|ladies ?finger|bendakaya)\b|బెండ|भिंडी/, 'Okra'],
  [/\b(cabbage)\b|पत्ता गोभी/, 'Cabbage'],
  [/\b(cauliflower)\b|फूल गोभी/, 'Cauliflower'],
  [/\b(bananas?|arati)\b|అరటి|केला/, 'Banana'],
  [/\b(mangoe?s?|mamidi)\b|మామిడి|आम/, 'Mango'],
  [/\b(papaya|boppayi)\b|బొప్పాయి|पपीता/, 'Papaya'],
  [/\b(guava|jama)\b|జామ|अमरूद/, 'Guava'],
  [/\b(pomegranate|danimma|anar)\b|దానిమ్మ|अनार/, 'Pomegranate'],
  [/\b(grapes?|draksha)\b|ద్రాక్ష|अंगूर/, 'Grapes'],
  [/\b(coconut|kobbari)\b|కొబ్బరి|नारियल/, 'Coconut'],
  [/\b(turmeric|haldi)\b|హల్దీ|हल्दी/, 'Turmeric'],
  [/\b(sorghum|jowar|jonna)\b|జొన్న|ज्वार/, 'Sorghum'],
  [/\b(bajra|pearl ?millet|sajja)\b|సజ్జ|बाजरा/, 'Pearl Millet'],
  [/\b(ragi|finger ?millet)\b|రాగి|रागी/, 'Ragi'],
  [/\b(soya ?beans?|soya)\b|సోయా|सोयाबीन/, 'Soybean'],
  [/\b(sunflower|poddu ?thirugudu)\b|పొద్దుతిరుగుడు|सूरजमुखी/, 'Sunflower'],
  [/\b(mustard|sarson|aavalu)\b|ఆవాలు|सरसों/, 'Mustard'],
  [/\b(sesame|nuvvulu|gingelly)\b|నువ్వులు|तिल/, 'Sesame'],
  [/\bwheat\b|గోధుమ|गेहूं/, 'Wheat'],
];

/** The crop named first in the text, so "fertilizer for brinjal after cotton" reads brinjal. */
function firstCrop(t: string): string | undefined {
  let best: { at: number; crop: string } | undefined;
  for (const [re, crop] of CROPS) {
    const m = re.exec(t);
    if (m && (!best || m.index < best.at)) best = { at: m.index, crop };
  }
  return best?.crop;
}

export function extractFarmInputs(text: string): FarmInputs {
  const t = text.toLowerCase();
  const out: FarmInputs = {
    N: firstNumber(t, [new RegExp(`\\b(?:n|nitrogen)${SEP}${NUM}`)]),
    P: firstNumber(t, [new RegExp(`\\b(?:p|phosphorus|phosphorous)${SEP}${NUM}`)]),
    K: firstNumber(t, [new RegExp(`\\b(?:k|potassium)${SEP}${NUM}`)]),
    ph: firstNumber(t, [new RegExp(`\\bph${SEP}${NUM}`)]),
    temperature: firstNumber(t, [new RegExp(`\\b(?:temperature|temp)${SEP}${NUM}`), new RegExp(`${NUM}\\s*(?:°\\s*c|degrees?)\\b`)]),
    humidity: firstNumber(t, [new RegExp(`\\bhumidity${SEP}${NUM}`), new RegExp(`${NUM}\\s*%\\s*humidity`)]),
    rainfall: firstNumber(t, [new RegExp(`\\b(?:rainfall|rain)${SEP}${NUM}`), new RegExp(`${NUM}\\s*mm\\b`)]),
    ec: firstNumber(t, [new RegExp(`\\bec${SEP}${NUM}`)]),
    organicCarbon: firstNumber(t, [new RegExp(`\\b(?:organic carbon|oc)${SEP}${NUM}`)]),
    acres: firstNumber(t, [new RegExp(`${NUM}\\s*(?:acres?|ekar|ekaram|ఎకరా|एकड़)`)]),
    fertilizerKgPerAcre: firstNumber(t, [new RegExp(`${NUM}\\s*kg\\s*(?:per|/|an?)\\s*acre`)]),
    soilMoisture: firstNumber(t, [new RegExp(`\\bmoisture${SEP}${NUM}`)]),
  };

  // "black cotton soil" names a soil, not the crop cotton.
  out.crop = firstCrop(t.replace(/black[ -]cotton/g, ' '));

  const stage = t.match(/\b(basal|sowing|initial|vegetative|flowering|maturity)\b/)?.[1];
  if (stage) out.stage = stage;

  // Soil words only: "black gram" and "red gram" are crops.
  if (/\bblack\b(?!\s*gram)|regadi/.test(t)) out.soilType = 'Black Cotton';
  else if (/\bred\b(?!\s*gram)|chalka/.test(t)) out.soilType = 'Red Sandy Loam';
  else if (/alluvial/.test(t)) out.soilType = 'Alluvial';

  const irrigation = t.match(/\b(drip|borewell|canal|rainfed|sprinkler|flood)\b/)?.[1];
  if (irrigation) out.irrigationType = irrigation[0].toUpperCase() + irrigation.slice(1);

  const season = t.match(/\b(kharif|rabi|zaid)\b/)?.[1];
  if (season) out.season = season[0].toUpperCase() + season.slice(1);

  for (const k of Object.keys(out) as Array<keyof FarmInputs>) if (out[k] === undefined) delete out[k];
  return out;
}

/** Inputs from several messages, oldest first; a later message overrides an earlier one. */
export function mergeFarmInputs(texts: string[]): FarmInputs {
  return texts.reduce<FarmInputs>((acc, text) => ({ ...acc, ...extractFarmInputs(text) }), {});
}

const cap = (s?: string) => (s ? s[0].toUpperCase() + s.slice(1) : undefined);

/** Tool arguments for an ML tool, from what the farmer typed. Missing values stay missing. */
export function mlToolArgs(tool: MlToolName, inp: FarmInputs, latestText: string): Record<string, unknown> {
  switch (tool) {
    case 'ml_predict_disease':
      return { crop_name: inp.crop, farmer_symptoms: latestText };
    case 'ml_recommend_crop':
      return { N: inp.N, P: inp.P, K: inp.K, ph: inp.ph, temperature: inp.temperature, humidity: inp.humidity, rainfall: inp.rainfall, soil_type: inp.soilType, season: inp.season };
    case 'ml_analyze_soil':
      return { N: inp.N, P: inp.P, K: inp.K, ph: inp.ph, ec: inp.ec, organic_carbon: inp.organicCarbon, soil_type: inp.soilType };
    case 'ml_recommend_fertilizer': {
      const stage = inp.stage === 'sowing' || inp.stage === 'initial' ? 'Basal' : cap(inp.stage);
      return { crop_name: inp.crop, crop_growth_stage: stage, land_acres: inp.acres, measured_n: inp.N, measured_p: inp.P, measured_k: inp.K, ph: inp.ph, soil_texture: inp.soilType };
    }
    case 'ml_predict_yield':
      return { crop: inp.crop, land_acres: inp.acres, irrigation_type: inp.irrigationType, soil_type: inp.soilType, seasonal_rainfall_mm: inp.rainfall, fertilizer_applied_kg_per_acre: inp.fertilizerKgPerAcre, ph: inp.ph, temperature_c: inp.temperature, season: inp.season };
    case 'ml_recommend_irrigation': {
      const stage = inp.stage === 'sowing' || inp.stage === 'basal' ? 'Initial' : cap(inp.stage);
      return { crop: inp.crop, growth_stage: stage, soil_type: inp.soilType, soil_moisture_pct: inp.soilMoisture, irrigation_method: inp.irrigationType, land_acres: inp.acres };
    }
  }
}
