import { AgentTool, FarmerContext, ServiceAction, UICard } from '../types.js';
import { serviceActionTools } from './service-actions.js';
import { WeatherService } from '../../weather.service.js';
import { RAGService } from '../rag.service.js';
import { MLService, MLServiceUnavailableError } from '../../ml.service.js';
import { MarketplaceClient, FieldClient } from '../../../config/clients.js';

export interface ToolExecutionResponse {
  /** Facts for the LLM to base its reply on (not shown to the farmer as-is). */
  summary: string;
  uiCards?: UICard[];
  rawResult?: any;
  /**
   * 'ok' when omitted. Anything else means the tool produced no answer and the reply must say why:
   * 'invalid' (values it cannot use) and 'denied' (needs a logged-in farmer) come from the tool runner.
   */
  status?: 'ok' | 'needs_input' | 'unavailable' | 'no_data' | 'declined' | 'invalid' | 'denied';
  /** Plain, farmer-facing sentence (English) used directly when no LLM is available to phrase the reply. */
  farmerMessage?: string;
  /** A request card for the farmer to confirm, or an app section to open. */
  action?: ServiceAction;
}

// ----------------------------------------------------------------------------
// Honesty helpers. A tool never invents a value the farmer, their profile or a
// live data source did not supply. If something required is missing it says so
// and the assistant asks the farmer; if a service is down it says so.
// ----------------------------------------------------------------------------
const present = (v: unknown): boolean =>
  v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && Number.isNaN(v));

const num = (v: unknown): number | undefined =>
  present(v) && Number.isFinite(Number(v)) ? Number(v) : undefined;

const needInputs = (toolLabel: string, missing: string[], hint = ''): ToolExecutionResponse => ({
  summary:
    `${toolLabel} cannot run yet. Missing: ${missing.join(', ')}. ` +
    `Ask the farmer for these values. Do not guess, estimate or assume any of them.${hint ? ' ' + hint : ''}`,
  rawResult: { status: 'needs_input', missing },
  status: 'needs_input',
  farmerMessage: `I need a few details first: ${missing.join(', ')}. Please tell me and I will continue.`,
});

const serviceUnavailable = (toolLabel: string): ToolExecutionResponse => ({
  summary:
    `${toolLabel} is temporarily unavailable. Do not produce a substitute answer or numbers of your own; ` +
    `tell the farmer to try again later or to contact the nearest Agricultural Extension Officer (AEO) or KVK.`,
  rawResult: { status: 'unavailable' },
  status: 'unavailable',
  farmerMessage: `${toolLabel} is not available right now. Please try again later, or contact your nearest Agricultural Extension Officer (AEO) or KVK.`,
});

const assumedNote = (items: string[]): string =>
  items.length
    ? ` These inputs were not provided, so the model used its built-in typical values: ${items.join('; ')}. Tell the farmer this clearly.`
    : '';

/** Runs an ML-backed tool, turning an unreachable ML service into an honest "unavailable" answer. */
async function withMl(toolLabel: string, run: () => Promise<ToolExecutionResponse>): Promise<ToolExecutionResponse> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof MLServiceUnavailableError) return serviceUnavailable(toolLabel);
    throw err;
  }
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * When the farmer named no crop, tools use the crop in their profile. Say so, so a reply is never
 * silently about a different crop than the one the farmer had in mind.
 */
const profileCropNote = (namedCrop: unknown, context: FarmerContext): string =>
  !present(namedCrop) && present(context.primaryCrop) ? ' (the crop in your profile)' : '';

/** Farmer-facing note about inputs the model filled with typical values. */
const assumedForFarmer = (items: string[]): string =>
  items.length ? ` I used typical values for: ${items.join('; ')}.` : '';

/** Live (never simulated) weather for the first place name that can be geocoded. */
async function liveWeatherFor(placeNames: Array<string | undefined>) {
  for (const name of placeNames) {
    if (!present(name)) continue;
    const place = await WeatherService.geocode(String(name));
    if (!place) continue;
    const weather = await WeatherService.getWeather(place.lat, place.lon);
    if (weather.source !== 'live') return null;
    const f0 = num(weather.forecast?.[0]?.rainfallMm);
    const f1 = num(weather.forecast?.[1]?.rainfallMm);
    const hist = weather.rainfallHistory || [];
    const h1 = num(hist[hist.length - 1]?.rainfallMm);
    const h2 = num(hist[hist.length - 2]?.rainfallMm);
    return {
      place,
      weather,
      // "Today + tomorrow" and "yesterday + the day before" as 48-hour approximations.
      rainNext48hMm: f0 !== undefined && f1 !== undefined ? round1(f0 + f1) : undefined,
      rainPast48hMm: h1 !== undefined && h2 !== undefined ? round1(h1 + h2) : undefined,
    };
  }
  return null;
}

/** Mandi rows older than this are reported as old, with their date. */
export const MANDI_STALE_DAYS = 3;

const indiaDay = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });
const rupees = (n: unknown) => (num(n) !== undefined ? `₹${Math.round(Number(n)).toLocaleString('en-IN')}` : 'n/a');

/**
 * The mandi rows themselves (market, date, modal, min and max) for the reply model, newest first,
 * and whether they are old. Prices are only ever quoted from here.
 */
export function mandiSummary(commodity: string, prices: any[], now = Date.now()): Pick<ToolExecutionResponse, 'summary' | 'rawResult' | 'farmerMessage'> {
  const rows = prices.slice(0, 5).map((p) => {
    const at = p.priceDate ? new Date(p.priceDate) : undefined;
    const valid = at && !Number.isNaN(at.getTime());
    return {
      market: [p.market, p.district].filter(present).join(', ') || 'unnamed market',
      date: valid ? indiaDay(at!) : 'date not recorded',
      ageDays: valid ? Math.floor((now - at!.getTime()) / 86_400_000) : undefined,
      line: `modal ${rupees(p.modalPrice)} (min ${rupees(p.minPrice)}, max ${rupees(p.maxPrice)})${p.variety ? `, variety ${p.variety}` : ''}`,
    };
  });
  const newest = rows.map((r) => r.ageDays).filter((d): d is number => d !== undefined).sort((a, b) => a - b)[0];
  const stale = newest === undefined || newest > MANDI_STALE_DAYS;
  const list = rows.map((r) => `${r.market} on ${r.date}: ${r.line}`).join('; ');
  return {
    summary:
      `Mandi prices for ${commodity} from Kissan Mithar's market data, newest first: ${list}. ` +
      'Quote only these markets, dates and prices, and always say the date. The unit is not recorded: do not name one unless the farmer asks, then say mandi rates are usually per quintal. ' +
      (stale
        ? `These are old (${newest === undefined ? 'no date recorded' : `the newest is ${newest} days old`}): tell the farmer today's price may be different and to check the market or e-NAM before selling.`
        : ''),
    rawResult: { status: stale ? 'stale' : 'ok', rows: rows.length, newestAgeDays: newest },
    farmerMessage: `${commodity}: ${rows.map((r) => `${r.market} (${r.date}) ${r.line}`).join('; ')}.${stale ? ' These prices are old; please check today\'s rate before selling.' : ''}`,
  };
}

/** Live weather with the reading now kept apart from the forecast, each with its time or date. */
export function weatherSummary(placeLabel: string, weather: any): string {
  const c = weather.current || {};
  const at = weather.cachedAt || c.lastUpdated;
  const time = at ? new Date(at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : undefined;
  const now = [
    num(c.tempC) !== undefined ? `${c.tempC}°C` : undefined,
    c.conditionText,
    num(c.humidity) !== undefined ? `humidity ${c.humidity}%` : undefined,
    num(c.precipitationMm) !== undefined ? `rain now ${c.precipitationMm} mm` : undefined,
  ].filter(present).join(', ');
  const days = (weather.forecast || []).slice(0, 3).map((d: any) => {
    const parts = [
      num(d.maxTempC) !== undefined && num(d.minTempC) !== undefined ? `${d.minTempC}–${d.maxTempC}°C` : undefined,
      d.conditionText,
      num(d.rainProbability) !== undefined ? `rain chance ${d.rainProbability}%` : undefined,
      num(d.rainfallMm) !== undefined ? `rain expected ${d.rainfallMm} mm` : undefined,
    ].filter(present).join(', ');
    return `${d.dayName || d.date} (${d.date}): ${parts}`;
  });
  return `Weather for ${placeLabel}. Current conditions${time ? ` at ${time} IST` : ''} (a live estimate, not a rain gauge reading): ${now || 'not reported'}. ` +
    `Forecast (not yet happened, may change): ${days.join('; ') || 'not reported'}. ` +
    'When you answer, say which part is the current conditions and which is the forecast.';
}

export const agentTools: AgentTool[] = [
  // 1. Product Catalog Search
  {
    name: 'search_products',
    description: 'Searches the Kissan Mithar agricultural store catalog for certified seeds, fertilizers, bio-pesticides, and farm equipment.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Product name or nutrient, e.g. DAP, Urea, Blitox, Cotton Seeds' },
        category: { type: 'string', description: 'Category e.g. FERTILIZERS, SEEDS, CROP_PROTECTION_CHEMICAL' },
      },
      required: ['query'],
    },
    execute: async (args: { query: string; category?: string }, _context: FarmerContext): Promise<ToolExecutionResponse> => {
      if (!present(args.query)) return needInputs('Product search', ['product or nutrient name']);

      // Real catalogue only. No placeholder products, prices, stock or ratings.
      const products: any[] = (await MarketplaceClient.searchProducts(args.query, args.category)) || [];
      if (products.length === 0) {
        return {
          summary: `No products matching "${args.query}" were found in the store catalogue right now (or the catalogue could not be reached). Do not name, price or recommend any product from memory.`,
          rawResult: { status: 'no_results' },
          status: 'no_data',
          farmerMessage: `I could not find "${args.query}" in the store catalogue right now.`,
        };
      }

      const uiCards: UICard[] = products.map((prod) => ({
        type: 'PRODUCT_CARD',
        title: prod.name,
        data: {
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          brand: prod.brand,
          technicalName: prod.technicalName,
          packagingSize: prod.packagingSize,
          price: prod.price,
          mrp: prod.mrp,
          discountPercent: prod.discountPercent,
          inStock: prod.inStock,
          imageUrl: prod.imageUrls?.[0],
          dosageGuide: prod.dosageGuide,
        },
        actions: [
          {
            label: 'Add to Cart',
            actionType: 'CART_ADD',
            payload: { productId: prod.id, productName: prod.name, price: prod.price, quantity: 1 },
          },
          {
            label: 'Buy Now (COD)',
            actionType: 'QUICK_BUY',
            payload: { productId: prod.id, productName: prod.name, price: prod.price, quantity: 1 },
          },
        ],
      }));

      return {
        summary: `Found ${products.length} products matching "${args.query}" in the store catalogue.`,
        uiCards,
      };
    },
  },

  // 2. Mandi Price Intelligence
  {
    name: 'get_mandi_prices',
    description: 'Retrieves live APMC mandi market commodity prices, price trends (Up/Down/Stable), and minimum/modal prices.',
    parameters: {
      type: 'object',
      properties: {
        commodity: { type: 'string', description: 'Commodity name, e.g. Paddy, Cotton, Chilli, Maize' },
        state: { type: 'string', description: 'State name e.g. Telangana, Andhra Pradesh' },
      },
      required: [],
    },
    execute: async (args: { commodity?: string; state?: string }, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const commodity = present(args.commodity) ? String(args.commodity) : context.primaryCrop;
      if (!present(commodity)) return needInputs('Mandi price lookup', ['commodity (which crop)']);

      // Real marketplace data only. No sample markets or prices.
      const prices: any[] = (await MarketplaceClient.getMandiPrices(commodity as string, args.state || context.state)) || [];
      if (prices.length === 0) {
        return {
          summary: `No current mandi price data is available for ${commodity}${profileCropNote(args.commodity, context)} right now. Do not quote, estimate or recall any price; suggest checking the nearest APMC market or the e-NAM portal.`,
          rawResult: { status: 'no_data' },
          status: 'no_data',
          farmerMessage: `I do not have current mandi prices for ${commodity}${profileCropNote(args.commodity, context)} right now. Please check your nearest APMC market or the e-NAM portal.`,
        };
      }

      const uiCards: UICard[] = [
        {
          type: 'MANDI_CARD',
          title: `APMC Mandi Rates for ${commodity}`,
          data: { commodity, markets: prices },
        },
      ];

      return { ...mandiSummary(String(commodity) + profileCropNote(args.commodity, context), prices), uiCards };
    },
  },

  // 3. Hyperlocal Weather Forecast
  {
    name: 'get_weather_forecast',
    description: 'Retrieves live local weather, rainfall probability, humidity, and agronomy spraying advisories for the farm location.',
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'Village or district name' },
      },
      required: [],
    },
    execute: async (args: { location?: string }, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const candidates = [args.location, context.village, context.district].filter(present) as string[];
      if (candidates.length === 0) return needInputs('Weather forecast', ['location (village or district name)']);

      const live = await liveWeatherFor(candidates);
      if (!live) {
        return {
          summary: `Live weather could not be retrieved for ${candidates[0]}. Do not state or estimate any weather conditions; suggest checking the IMD forecast or trying again shortly.`,
          rawResult: { status: 'unavailable' },
          status: 'unavailable',
          farmerMessage: `I could not get live weather for ${candidates[0]} right now. Please check the IMD forecast or try again shortly.`,
        };
      }

      const { place, weather } = live;
      const placeLabel = place.region ? `${place.name}, ${place.region}` : place.name;
      const rainProb = num(weather.forecast?.[0]?.rainProbability);
      const temp = num(weather.current?.tempC);
      const sprayAdvisory =
        rainProb === undefined
          ? 'Spray advisory unavailable: rain probability was not reported.'
          : rainProb > 50
            ? '⚠️ Rain likely today. Delay pesticide or foliar fertilizer spraying.'
            : '✅ Low chance of rain today; morning or evening is suitable for spraying.';

      const uiCards: UICard[] = [
        {
          type: 'WEATHER_CARD',
          title: `Weather & Spray Advisory for ${placeLabel}`,
          data: {
            location: placeLabel,
            temp,
            condition: weather.current?.conditionText,
            humidity: num(weather.current?.humidity),
            rainfallProbability: rainProb,
            sprayAdvisory,
          },
        },
      ];

      return {
        summary: `${weatherSummary(placeLabel, weather)} (Place found from the name "${candidates[0]}"; confirm it is the right place.)`,
        uiCards,
      };
    },
  },

  // 4. Machinery Booking
  {
    name: 'book_machinery',
    description: 'Finds available tractors, drone sprayers, and harvesting machinery for rental near the farm.',
    parameters: {
      type: 'object',
      properties: {
        machineryType: { type: 'string', description: 'Type: Tractor, Drone Sprayer, Harvester, Rotavator' },
        acreage: { type: 'number', description: 'Farm acreage to operate on' },
      },
      required: ['machineryType'],
    },
    execute: async (args: { machineryType: string; acreage?: number }, context: FarmerContext): Promise<ToolExecutionResponse> => {
      if (!present(args.machineryType)) return needInputs('Machinery lookup', ['machinery type']);
      const type = String(args.machineryType);
      const acres = num(args.acreage) ?? num(context.landAcres) ?? null;
      const remoteAvail = await FieldClient.checkMachinery(type, context.village, context.district);
      // Only report availability that the fleet registry actually confirms.
      const available = remoteAvail?.status === 'AVAILABLE';
      const statusLabel = available ? 'AVAILABLE' : remoteAvail ? 'UNAVAILABLE' : 'UNKNOWN';

      const bookingNote = 'Machinery cannot be booked from this chat yet, and no list of owners is available here; do not offer to book it or open a machinery screen. If the farmer needs help arranging it, offer an expert call.';
      const uiCards: UICard[] = [
        {
          type: 'BOOKING_CARD',
          title: `${type} Rental Availability`,
          data: {
            serviceType: 'MACHINERY',
            machineryType: type,
            acreage: acres,
            hourlyRate: available ? remoteAvail.hourlyRate : null,
            rateUnit: available ? remoteAvail.rateUnit : null,
            operatorLocation: available ? remoteAvail.operatorLocation : null,
            availableUnits: remoteAvail?.availableUnits ?? 0,
            status: statusLabel,
            message: `${available ? '' : (remoteAvail?.message || 'Availability could not be confirmed right now.') + ' '}${bookingNote}`,
          },
          // No action buttons: no booking is created from chat, so none is offered.
        },
      ];

      return {
        summary: available
          ? `Found ${remoteAvail.availableUnits ?? 1} available ${type} option(s) near ${remoteAvail.operatorLocation || context.village || 'your location'} from ₹${remoteAvail.hourlyRate} ${remoteAvail.rateUnit}. ${bookingNote} Do not say a booking or callback has been arranged.`
          : `No ${type} is confirmed available near ${context.village || context.district || 'your location'} right now. ${bookingNote} Do not say a booking or callback has been arranged.`,
        status: available ? 'ok' : remoteAvail ? 'no_data' : 'unavailable',
        rawResult: { found: available ? Number(remoteAvail.availableUnits ?? 1) : 0 },
        uiCards,
      };
    },
  },

  // 6. ML Crop Suitability Recommendation
  {
    name: 'ml_recommend_crop',
    description: 'Invokes the Python ML microservice crop recommendation model to recommend optimal crops. Requires N, P, K, pH, temperature, humidity and rainfall; ask the farmer for any that are missing.',
    parameters: {
      type: 'object',
      properties: {
        N: { type: 'number', description: 'Available Nitrogen (kg/ha)' },
        P: { type: 'number', description: 'Available Phosphorus (kg/ha)' },
        K: { type: 'number', description: 'Available Potassium (kg/ha)' },
        ph: { type: 'number', description: 'Soil pH (0-14)' },
        temperature: { type: 'number', description: 'Ambient temperature in Celsius' },
        humidity: { type: 'number', description: 'Relative humidity %' },
        rainfall: { type: 'number', description: 'Seasonal rainfall in mm' },
        soil_type: { type: 'string', description: 'Soil type e.g. Black Cotton, Red Sandy Loam, Alluvial' },
        season: { type: 'string', description: 'Crop season: Kharif, Rabi, Zaid' },
        location: { type: 'string', description: 'District or State e.g. Warangal, Adilabad, Telangana' },
      },
      required: ['N', 'P', 'K', 'ph', 'temperature', 'humidity', 'rainfall'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const required: Array<[string, string]> = [
        ['N', 'soil nitrogen (N, kg/ha)'], ['P', 'soil phosphorus (P, kg/ha)'], ['K', 'soil potassium (K, kg/ha)'],
        ['ph', 'soil pH'], ['temperature', 'average temperature (°C)'], ['humidity', 'relative humidity (%)'],
        ['rainfall', 'seasonal rainfall (mm)'],
      ];
      const missing = required.filter(([k]) => num(args[k]) === undefined).map(([, label]) => label);
      if (missing.length) {
        return needInputs('Crop recommendation', missing, 'If the farmer has no soil test, advise getting a Soil Health Card test at the nearest KVK or soil testing lab first.');
      }

      return withMl('Crop recommendation', async () => {
        const mlResult = await MLService.recommendCrop({
          N: Number(args.N),
          P: Number(args.P),
          K: Number(args.K),
          ph: Number(args.ph),
          temperature: Number(args.temperature),
          humidity: Number(args.humidity),
          rainfall: Number(args.rainfall),
          soil_type: args.soil_type || context.soilType,
          location: args.location || context.district,
          season: args.season,
          farmerId: context.farmerId,
        });

        const primary = mlResult.recommended_crops?.[0];
        const alternatives = mlResult.alternative_crops || [];
        const altNames = alternatives.map(a => a.crop).join(', ');
        const warningsText = mlResult.warnings && mlResult.warnings.length > 0
          ? ` Note: ${mlResult.warnings.join(' ')}`
          : '';
        const score = num(primary?.confidence);
        const scoreText = score !== undefined ? `${Math.round(score * 100)}%` : undefined;

        const summary = primary
          ? `ML Crop Recommendation Engine (Model ${mlResult.model_version}) suggests ${primary.crop}${scoreText ? ` (model suitability score ${scoreText}, not a guarantee)` : ''}. Ranked alternatives: ${altNames || 'None'}.${warningsText}`
          : `No suitable crop identified for current soil parameters.${warningsText}`;
        const farmerMessage = primary
          ? `The KM 360 crop model suggests ${primary.crop}${scoreText ? ` (suitability score ${scoreText})` : ''}. Other options: ${altNames || 'none'}. This is a model suggestion, not a guarantee.${warningsText}`
          : `The crop model could not find a suitable crop for these soil values.${warningsText}`;

        const uiCards: UICard[] = [];
        if (primary) {
          uiCards.push({
            type: 'DIAGNOSIS_CARD',
            title: `🌾 Recommended Crop: ${primary.crop}`,
            data: {
              primaryCrop: primary.crop,
              suitabilityScore: scoreText,
              description: primary.description,
              season: primary.seasonal_suitability,
              soil: primary.soil_suitability,
              advisory: primary.agronomic_advisory,
              alternatives: alternatives.map(a => ({ name: a.crop, score: num(a.confidence) !== undefined ? `${Math.round(a.confidence * 100)}%` : undefined })),
              modelVersion: mlResult.model_version,
              warnings: mlResult.warnings,
            },
          });
        }
        return { summary, uiCards, rawResult: mlResult, farmerMessage };
      });
    },
  },

  // 7. ML Soil Nutrient & Deficiency Analysis
  {
    name: 'ml_analyze_soil',
    description: 'Analyzes soil laboratory test parameters (N, P, K, pH, EC, Organic Carbon) against Indian Soil Health Card standards to diagnose nutrient deficits and edaphic hazards. N, P, K and pH are required.',
    parameters: {
      type: 'object',
      properties: {
        N: { type: 'number', description: 'Available Nitrogen (kg/ha)' },
        P: { type: 'number', description: 'Available Phosphorus (kg/ha)' },
        K: { type: 'number', description: 'Available Potassium (kg/ha)' },
        ph: { type: 'number', description: 'Soil pH value (0-14)' },
        ec: { type: 'number', description: 'Electrical conductivity (dS/m)' },
        organic_carbon: { type: 'number', description: 'Soil organic carbon %' },
        soil_type: { type: 'string', description: 'Soil texture/type e.g. Black Cotton, Red Sandy Loam' },
        location: { type: 'string', description: 'District / State' },
      },
      required: ['N', 'P', 'K', 'ph'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const required: Array<[string, string]> = [['N', 'soil nitrogen (N)'], ['P', 'soil phosphorus (P)'], ['K', 'soil potassium (K)'], ['ph', 'soil pH']];
      const missing = required.filter(([k]) => num(args[k]) === undefined).map(([, label]) => label);
      if (missing.length) return needInputs('Soil analysis', missing, 'These come from the farmer\'s Soil Health Card or lab report.');

      const ec = num(args.ec);
      const oc = num(args.organic_carbon);
      const assumed: string[] = [];
      if (ec === undefined) assumed.push('electrical conductivity (typical 0.45 dS/m)');
      if (oc === undefined) assumed.push('organic carbon (typical 0.50%)');

      return withMl('Soil analysis', async () => {
        const result = await MLService.analyzeSoil({
          N: Number(args.N),
          P: Number(args.P),
          K: Number(args.K),
          ph: Number(args.ph),
          ec,
          organic_carbon: oc,
          soil_type: args.soil_type || context.soilType,
          location: args.location || context.district,
          farmerId: context.farmerId,
        } as any);

        const reaction = result.soil_summary?.soil_reaction_class;
        const tier = result.soil_summary?.predicted_fertility_tier;
        const deficiencies = result.potential_deficiencies || [];
        const warnings = result.warnings || [];
        const farmerMessage = `Soil test result: ${reaction || 'soil reaction not reported'}, fertility ${tier || 'not reported'}. ` +
          (deficiencies.length
            ? `Possible shortfalls: ${deficiencies.map((d) => `${d.nutrient} (${d.correction})`).join('; ')}.`
            : 'No nutrient shortfall found.') +
          `${warnings.length ? ' ' + warnings.join(' ') : ''}${assumedForFarmer(assumed)}`;
        const summary = `Soil Health Card Analysis (Model ${result.model_version}): soil reaction ${reaction || 'not reported'}, fertility tier ${tier || 'not reported'}. ${deficiencies.length} potential deficiencies identified.${warnings.length > 0 ? ' Warnings: ' + warnings.join(' ') : ''}${assumedNote(assumed)}`;

        const uiCards: UICard[] = [{
          type: 'DIAGNOSIS_CARD',
          title: `🧪 Soil Health Card Diagnostic${tier ? ': ' + tier : ''}`,
          data: {
            soilSummary: result.soil_summary,
            deficiencies,
            expertReviewRequired: result.expert_review_required,
            warnings,
            assumedInputs: assumed,
            modelVersion: result.model_version,
          },
        }];

        return { summary, uiCards, rawResult: result, farmerMessage };
      });
    },
  },

  // 8. ML Crop-Specific Fertilizer Recommendation (STCR)
  {
    name: 'ml_recommend_fertilizer',
    description: 'Calculates STCR-adjusted nutrient requirements and a commercial fertilizer schedule. Requires the crop, the field area in acres and the growth stage; soil test values (N, P, K, pH) improve accuracy.',
    parameters: {
      type: 'object',
      properties: {
        crop_name: { type: 'string', description: 'Target crop e.g. Cotton, Paddy, Chilli, Maize' },
        crop_growth_stage: { type: 'string', description: 'Basal, Vegetative, Flowering, Maturity' },
        land_acres: { type: 'number', description: 'Acreage of the farm field' },
        measured_n: { type: 'number', description: 'Soil test Nitrogen (kg/ha)' },
        measured_p: { type: 'number', description: 'Soil test Phosphorus (kg/ha)' },
        measured_k: { type: 'number', description: 'Soil test Potassium (kg/ha)' },
        ph: { type: 'number', description: 'Soil pH' },
        soil_texture: { type: 'string', description: 'Soil type e.g. Black Cotton, Red Sandy Loam' },
      },
      required: ['crop_name', 'crop_growth_stage', 'land_acres'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const crop = present(args.crop_name) ? String(args.crop_name) : context.primaryCrop;
      const acres = num(args.land_acres) ?? num(context.landAcres);
      const stage = present(args.crop_growth_stage) ? String(args.crop_growth_stage) : undefined;
      const missing: string[] = [];
      if (!present(crop)) missing.push('crop');
      if (acres === undefined || acres <= 0) missing.push('field area (acres)');
      if (!stage) missing.push('crop growth stage (basal, vegetative, flowering, maturity)');
      if (missing.length) return needInputs('Fertilizer recommendation', missing);


      return withMl('Fertilizer recommendation', async () => {
        const result = await MLService.recommendFertilizer({
          crop_name: crop as string,
          crop_growth_stage: stage,
          land_acres: acres,
          measured_n: num(args.measured_n),
          measured_p: num(args.measured_p),
          measured_k: num(args.measured_k),
          ph: num(args.ph),
          soil_texture: args.soil_texture || context.soilType,
          farmerId: context.farmerId,
        } as any);

        // The model has no doses for this crop: say so; never fall back to another crop's plan.
        if (result.status === 'unsupported_crop') {
          const covered = (result.supported_crops || []).join(', ');
          return {
            summary: `The fertilizer model has no recommended dose for ${crop}. It covers: ${covered}. Do not give any fertilizer quantities for ${crop}; send the farmer to the nearest Agricultural Extension Officer (AEO) or KVK.`,
            rawResult: result,
            status: 'no_data',
            farmerMessage: `KM 360 does not have a fertilizer plan for ${crop}${profileCropNote(args.crop_name, context)} yet${covered ? ` (it covers ${covered})` : ''}. Please ask your nearest Agricultural Extension Officer (AEO) or KVK.`,
          };
        }

        const options = result.fertilizer_options || [];
        const prodNames = options.map((o: any) => `${o.product_name} (${o.total_quantity_needed})`).join(', ');
        // The model decides: it adjusts to the field only with a complete soil test (N, P, K and pH).
        const hasSoilTest = result.soil_test_supplied === true;
        const generalNote = hasSoilTest ? '' : ' No soil test values were supplied, so this is a general crop-stage recommendation, not adjusted to the field; advise a soil test.';
        const farmerMessage = `For ${acres} acres of ${crop}${profileCropNote(args.crop_name, context)} (${stage}): ${prodNames || 'the model returned no fertilizer'}.` +
          (hasSoilTest ? '' : ' This is a general recommendation; a soil test will make it fit your field.');
        const summary = `Fertilizer Formulation Engine for ${acres} acres of ${crop}${profileCropNote(args.crop_name, context)} (${stage}): recommended inputs: ${prodNames || 'none returned'}.${generalNote}`;

        const uiCards: UICard[] = [{
          type: 'DIAGNOSIS_CARD',
          title: `🌱 Fertilizer Schedule for ${crop} (${acres} Acres)`,
          data: {
            crop,
            acres,
            growthStage: stage,
            soilTestSupplied: hasSoilTest,
            nutrientRecommendations: result.nutrient_recommendations,
            schedule: result.schedule,
            fertilizerOptions: result.fertilizer_options,
            expertReviewRequired: result.expert_review_required,
            warnings: result.warnings,
            modelVersion: result.model_version,
          },
        }];

        return { summary, uiCards, rawResult: result, farmerMessage };
      });
    },
  },

  // 9. ML Crop Disease Detection & Pest Diagnosis
  {
    name: 'ml_predict_disease',
    description: 'Diagnoses crop disease or pest infestation from photographs and visual leaf symptoms across Paddy, Cotton, Chilli, Maize, and Groundnut.',
    parameters: {
      type: 'object',
      properties: {
        crop_name: { type: 'string', description: 'Crop name e.g. Paddy, Cotton, Chilli, Maize, Groundnut' },
        farmer_symptoms: { type: 'string', description: 'Observed visible symptoms on leaves, stems, or fruits' },
        growth_stage: { type: 'string', description: 'Crop growth stage' },
        location: { type: 'string', description: 'Farm location / district' },
        imageBase64: { type: 'string', description: 'Base64-encoded leaf photograph if provided' },
      },
      required: [],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      // Never assume a crop: the engine only filters by crop when one is actually known.
      const crop = args.crop_name || context.primaryCrop || undefined;
      const result = await MLService.predictDisease({
        crop_name: crop,
        farmer_symptoms: args.farmer_symptoms,
        growth_stage: args.growth_stage,
        location: args.location || context.district,
        imageBase64: args.imageBase64,
        farmerId: context.farmerId,
      });

      // The engine declines to guess (no photo, blurry photo, model or service unavailable).
      // Do not produce a card or name any disease; tell the farmer what to do next.
      if (result.diagnosis_available === false || result.status === 'no_diagnosis') {
        const steps = (result.next_steps || []).join(' ');
        return {
          summary: `No diagnosis could be made (${result.no_diagnosis_reason || 'UNKNOWN'}). ${result.recommended_verification} ${steps} Do not name a disease or recommend any chemical; advise the farmer to retake the photo or consult an Agricultural Extension Officer.`,
          rawResult: result,
          status: 'declined',
          farmerMessage: `${result.recommended_verification} ${(result.next_steps || []).join(' ')}`.trim(),
        };
      }

      const unvalidatedNote = result.validation_status === 'UNVALIDATED_PROTOTYPE'
        ? ' This is a preliminary, unverified prototype result: say so clearly and ask the farmer to confirm with an Agricultural Extension Officer before spraying anything.'
        : '';
      const summary = `Crop Diagnostic Engine (Model ${result.model_version}) suggests ${result.disease_name} (model score ${Math.round(result.confidence * 100)}%, not a guarantee; Severity: ${result.severity}). Suggested treatment: ${result.chemical_treatment || result.organic_treatment}. ${result.limitations_and_disclaimers}${unvalidatedNote}`;

      const farmerMessage = `Possible problem: ${result.disease_name} (model score ${Math.round(result.confidence * 100)}%, severity ${result.severity}). ` +
        (result.validation_status === 'UNVALIDATED_PROTOTYPE'
          ? 'This is an early, unverified result. Please confirm with your Agricultural Extension Officer (AEO) or KVK before spraying anything. '
          : '') +
        `Suggested treatment: ${String(result.chemical_treatment || result.organic_treatment || 'none given').replace(/\.+$/, '')}.`;

      const uiCards: UICard[] = [{
        type: 'DIAGNOSIS_CARD',
        title: `🔬 Diagnostic Report: ${result.disease_name}`,
        data: {
          condition: result.disease_name,
          crop: result.crop,
          confidence: `${Math.round(result.confidence * 100)}%`,
          severity: result.severity,
          causal: result.causal_organism,
          observations: result.visible_observations,
          verification: result.recommended_verification,
          chemicalTreatment: result.chemical_treatment,
          organicTreatment: result.organic_treatment,
          prevention: result.preventative_measures,
          expertEscalation: result.expert_escalation_status,
          alternatives: result.alternative_possibilities,
          disclaimer: result.limitations_and_disclaimers,
          modelVersion: result.model_version,
          validationStatus: result.validation_status,
        },
      }];

      return { summary, uiCards, rawResult: result, farmerMessage };
    },
  },

  // 10. ML Harvest Yield Prediction Regressor
  {
    name: 'ml_predict_yield',
    description: 'Forecasts potential crop harvest yield in Quintals/Acre and total production. Requires crop, acreage, district, irrigation type, soil type, seasonal rainfall and fertilizer applied; ask the farmer for any that are missing.',
    parameters: {
      type: 'object',
      properties: {
        crop: { type: 'string', description: 'Crop e.g. Paddy, Cotton, Chilli, Maize, Groundnut' },
        land_acres: { type: 'number', description: 'Cultivated land acreage' },
        district: { type: 'string', description: 'District in Telangana/AP' },
        irrigation_type: { type: 'string', description: 'Drip, Borewell, Canal, Rainfed' },
        soil_type: { type: 'string', description: 'Black Cotton, Red Sandy Loam, Alluvial' },
        seasonal_rainfall_mm: { type: 'number', description: 'Seasonal rainfall in mm' },
        fertilizer_applied_kg_per_acre: { type: 'number', description: 'Fertilizer applied (kg/acre)' },
        ph: { type: 'number', description: 'Soil pH, if known' },
        temperature_c: { type: 'number', description: 'Average temperature in Celsius, if known' },
        season: { type: 'string', description: 'Kharif, Rabi or Zaid, if known' },
      },
      required: ['crop', 'land_acres', 'district', 'irrigation_type', 'soil_type', 'seasonal_rainfall_mm', 'fertilizer_applied_kg_per_acre'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const crop = present(args.crop) ? String(args.crop) : context.primaryCrop;
      const acres = num(args.land_acres) ?? num(context.landAcres);
      const district = present(args.district) ? String(args.district) : context.district;
      const soil = present(args.soil_type) ? String(args.soil_type) : context.soilType;
      const irrigation = present(args.irrigation_type) ? String(args.irrigation_type) : undefined;
      const rain = num(args.seasonal_rainfall_mm);
      const fert = num(args.fertilizer_applied_kg_per_acre);

      const missing: string[] = [];
      if (!present(crop)) missing.push('crop');
      if (acres === undefined || acres <= 0) missing.push('field area (acres)');
      if (!present(district)) missing.push('district');
      if (!irrigation) missing.push('irrigation type (drip, borewell, canal, rainfed)');
      if (!present(soil)) missing.push('soil type');
      if (rain === undefined) missing.push('seasonal rainfall (mm)');
      if (fert === undefined) missing.push('fertilizer applied (kg per acre)');
      if (missing.length) return needInputs('Yield estimate', missing);

      const ph = num(args.ph);
      const temp = num(args.temperature_c);
      const season = present(args.season) ? String(args.season) : undefined;
      const assumed: string[] = [];
      if (ph === undefined) assumed.push('soil pH (typical 7.1)');
      if (temp === undefined) assumed.push('average temperature (typical 27.5°C)');
      if (!season) assumed.push('season (Kharif)');

      return withMl('Yield estimate', async () => {
        const result = await MLService.predictYield({
          crop: crop as string,
          land_acres: acres as number,
          district: district as string,
          irrigation_type: irrigation,
          soil_type: soil as string,
          seasonal_rainfall_mm: rain,
          fertilizer_applied_kg_per_acre: fert,
          ph,
          temperature_c: temp,
          season,
          farmerId: context.farmerId,
        });

        const farmerMessage = `Estimated ${crop}${profileCropNote(args.crop, context)} yield: ${result.estimated_yield_per_acre_quintals} quintals per acre, about ${result.total_estimated_production_quintals} quintals in total (likely range ${result.confidence_interval_90}). This is an estimate, not a guarantee.${assumedForFarmer(assumed)}`;
        const summary = `Yield Regressor (Model ${result.model_version}) estimates ${result.estimated_yield_per_acre_quintals} Quintals/Acre for ${crop}${profileCropNote(args.crop, context)} in ${result.district} (Total: ${result.total_estimated_production_quintals} Q, 90% range: ${result.confidence_interval_90}). This is a statistical projection, not a guaranteed harvest.${assumedNote(assumed)}`;

        const uiCards: UICard[] = [{
          type: 'DIAGNOSIS_CARD',
          title: `🌾 Harvest Yield Projection: ${crop} (${acres} Acres)`,
          data: {
            crop,
            acres,
            district: result.district,
            estimatedYieldPerAcre: `${result.estimated_yield_per_acre_quintals} Q/Acre`,
            totalEstimatedProduction: `${result.total_estimated_production_quintals} Quintals`,
            confidenceInterval90: result.confidence_interval_90,
            benchmarkDistrictAverage: `${result.benchmark_district_average_quintals} Q/Acre`,
            contributingFactors: result.important_contributing_factors,
            optimizationSuggestions: result.optimization_suggestions,
            limitations: result.prediction_limitations,
            assumedInputs: assumed,
            modelVersion: result.model_version,
          },
        }];

        return { summary, uiCards, rawResult: result, farmerMessage };
      });
    },
  },

  // 11. ML Smart Irrigation Recommendation
  {
    name: 'ml_recommend_irrigation',
    description: 'Evaluates crop water requirements and weather to advise if and how much irrigation is required. Requires crop, growth stage and soil type. Rain forecast and temperature are taken from live weather for the farmer\'s village or district when not given.',
    parameters: {
      type: 'object',
      properties: {
        crop: { type: 'string', description: 'Crop e.g. Cotton, Paddy, Chilli, Maize' },
        growth_stage: { type: 'string', description: 'Initial, Vegetative, Flowering, Maturity' },
        soil_type: { type: 'string', description: 'Black Cotton, Red Sandy Loam, Alluvial' },
        soil_moisture_pct: { type: 'number', description: 'Measured volumetric soil moisture %' },
        forecast_rain_48h_mm: { type: 'number', description: 'Upcoming 48-hour rain forecast in mm' },
        irrigation_method: { type: 'string', description: 'Drip, Sprinkler, Flood' },
        land_acres: { type: 'number', description: 'Land acreage' },
        location: { type: 'string', description: 'Village or district, used to fetch live weather' },
      },
      required: ['crop', 'growth_stage', 'soil_type'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const crop = present(args.crop) ? String(args.crop) : context.primaryCrop;
      const stage = present(args.growth_stage) ? String(args.growth_stage) : undefined;
      const soil = present(args.soil_type) ? String(args.soil_type) : context.soilType;

      const missing: string[] = [];
      if (!present(crop)) missing.push('crop');
      if (!stage) missing.push('crop growth stage (initial, vegetative, flowering, maturity)');
      if (!present(soil)) missing.push('soil type');
      if (missing.length) return needInputs('Irrigation advice', missing);

      // Weather inputs: farmer-provided value first, otherwise real live weather, otherwise missing.
      const live = await liveWeatherFor([args.location, context.village, context.district]);
      const forecastRain = num(args.forecast_rain_48h_mm) ?? live?.rainNext48hMm;
      if (forecastRain === undefined) {
        return needInputs('Irrigation advice', ['expected rain in the next 48 hours (mm), or the village/district so live weather can be fetched'],
          'Rain forecast is a safety input (waterlogging and wasted water); it must not be assumed to be zero.');
      }
      const temp = num(live?.weather.current?.tempC);
      const humidity = num(live?.weather.current?.humidity);
      const pastRain = live?.rainPast48hMm;
      const soilMoisture = num(args.soil_moisture_pct);
      const method = present(args.irrigation_method) ? String(args.irrigation_method) : undefined;
      const acres = num(args.land_acres) ?? num(context.landAcres);

      const assumed: string[] = [];
      if (soilMoisture === undefined) assumed.push('soil moisture (not measured)');
      if (temp === undefined) assumed.push('temperature (typical 30.5°C)');
      if (humidity === undefined) assumed.push('humidity (typical 60%)');
      if (pastRain === undefined) assumed.push('rain in the last 48 hours (assumed none)');
      if (!method) assumed.push('irrigation method (Drip)');
      if (acres === undefined) assumed.push('field area (1 acre)');

      return withMl('Irrigation advice', async () => {
        const result = await MLService.recommendIrrigation({
          crop: crop as string,
          growth_stage: stage,
          soil_type: soil as string,
          soil_moisture_pct: soilMoisture,
          temperature_c: temp,
          humidity_pct: humidity,
          rainfall_past_48h_mm: pastRain,
          forecast_rain_48h_mm: forecastRain,
          farm_location: live ? (live.place.region ? `${live.place.name}, ${live.place.region}` : live.place.name) : undefined,
          irrigation_method: method,
          land_acres: acres,
          farmerId: context.farmerId,
        });

        const waterReq = result.water_requirement;
        const farmerMessage = `${crop}${profileCropNote(args.crop, context)}: ` + (result.irrigation_needed
          ? `Irrigate (${result.urgency} priority): about ${waterReq.litres_per_acre} litres per acre (${waterReq.recommended_runtime_hours} hours of drip). ${result.suggested_timing}`
          : `No irrigation needed right now. ${result.assessment_summary}`) + assumedForFarmer(assumed);
        const source = num(args.forecast_rain_48h_mm) !== undefined ? 'farmer-supplied' : 'live weather';
        const summary = (result.irrigation_needed
          ? `Irrigation Engine (Model ${result.model_version}): irrigation NEEDED (${result.urgency} priority). Apply ${waterReq.litres_per_acre} litres/acre (${waterReq.recommended_runtime_hours} hrs drip runtime). ${result.suggested_timing}`
          : `Irrigation Engine (Model ${result.model_version}): no irrigation required at this time. ${result.assessment_summary}${result.rainfall_warnings.length > 0 ? ' Rain alert: ' + result.rainfall_warnings.join(' ') : ''}`)
          + ` (Crop: ${crop}${profileCropNote(args.crop, context)}. Rain forecast used: ${forecastRain} mm over ~48 h, ${source}.)${assumedNote(assumed)}`;

        const uiCards: UICard[] = [{
          type: 'DIAGNOSIS_CARD',
          title: `💧 Smart Irrigation Advisory: ${crop} (${result.urgency} Urgency)`,
          data: {
            crop,
            irrigationNeeded: result.irrigation_needed,
            urgency: result.urgency,
            assessmentSummary: result.assessment_summary,
            waterRequirement: result.water_requirement,
            suggestedTiming: result.suggested_timing,
            rainfallWarnings: result.rainfall_warnings,
            soilWaterBalance: result.soil_water_balance,
            limitations: result.uncertainty_and_limitations,
            forecastRain48hMm: forecastRain,
            assumedInputs: assumed,
            modelVersion: result.model_version,
          },
        }];

        return { summary, uiCards, rawResult: result, farmerMessage };
      });
    },
  },

  // 12. Agricultural Knowledge Retrieval (RAG)
  {
    name: 'rag_query_agricultural_corpus',
    description: 'Queries verified ICAR, State Agricultural University, and CIBRC handbooks for official pest, disease, and fertilizer guidelines.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Agricultural question or symptom keywords' },
        crop: { type: 'string', description: 'Crop name e.g. Paddy, Cotton, Chilli' },
      },
      required: ['query'],
    },
    execute: async (args: { query: string; crop?: string }, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const results = await RAGService.queryKnowledge(args.query, args.crop || context.primaryCrop);
      if (!results || results.length === 0) {
        return { summary: 'No specific research paper found. Consult local KVK agronomist.' };
      }
      const top = results[0];
      return {
        summary: `According to ${top.sourceName}: ${top.content.slice(0, 300)}...`,
        rawResult: results,
      };
    },
  },
  ...serviceActionTools,
];
