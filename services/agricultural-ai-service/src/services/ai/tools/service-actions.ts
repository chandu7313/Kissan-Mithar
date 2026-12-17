import { randomUUID } from 'crypto';
import { AgentTool, FarmerContext, ServiceAction } from '../types.js';
import type { ToolExecutionResponse } from './registry.js';

/**
 * KM 360 as the farmer's single front door: these tools turn what the farmer said into a filled-in
 * request for a Kissan Mithar service. They never send anything themselves. The app shows the request
 * as a card, and only when the farmer confirms (tap, or says "yes") does the app file it, with the
 * farmer's own login, at the same endpoint the service's own screen uses.
 */

const present = (v: unknown): boolean =>
  v !== undefined && v !== null && String(v).trim() !== '';

const num = (v: unknown): number | undefined =>
  present(v) && Number.isFinite(Number(v)) ? Number(v) : undefined;

/** How the details question starts and ends in each language (the offline engine looks for the start). */
export const NEED_DETAILS: Record<string, { start: string; end: string }> = {
  en: { start: 'I need a few details first: ', end: '. Please tell me and I will continue.' },
  te: { start: 'ముందు కొన్ని వివరాలు కావాలి: ', end: '. చెప్పండి, నేను కొనసాగిస్తాను.' },
  hi: { start: 'पहले कुछ जानकारी चाहिए: ', end: '। बताइए, फिर मैं आगे बढ़ूँगा।' },
  kn: { start: 'ಮೊದಲು ಕೆಲವು ವಿವರಗಳು ಬೇಕು: ', end: '. ಹೇಳಿ, ನಾನು ಮುಂದುವರಿಸುತ್ತೇನೆ.' },
};

/** The details a request can be missing, as the farmer hears them when no AI is free to ask. */
const MISSING_TEXT: Record<string, { te: string; hi: string; kn: string }> = {
  'type of work (weeding, sowing, spraying, harvesting…)': {
    te: 'ఏ పని (కలుపు తీయడం, విత్తడం, పిచికారీ, కోత…)',
    hi: 'कौन सा काम (निराई, बुवाई, छिड़काव, कटाई…)',
    kn: 'ಯಾವ ಕೆಲಸ (ಕಳೆ ತೆಗೆಯುವುದು, ಬಿತ್ತನೆ, ಸಿಂಪಡಣೆ, ಕೊಯ್ಲು…)',
  },
  'number of workers needed': { te: 'ఎంత మంది కూలీలు కావాలి', hi: 'कितने मज़दूर चाहिए', kn: 'ಎಷ್ಟು ಕೂಲಿಯವರು ಬೇಕು' },
  'the day work should start (today or a date within three months)': {
    te: 'పని ఏ రోజు మొదలవ్వాలి (ఈ రోజు, లేదా మూడు నెలల లోపు ఏదైనా తేదీ)',
    hi: 'काम किस दिन शुरू हो (आज, या तीन महीने के अंदर कोई तारीख)',
    kn: 'ಕೆಲಸ ಯಾವ ದಿನ ಶುರುವಾಗಬೇಕು (ಇಂದು, ಅಥವಾ ಮೂರು ತಿಂಗಳೊಳಗಿನ ಯಾವುದಾದರೂ ದಿನ)',
  },
  'what the problem is': { te: 'సమస్య ఏమిటి', hi: 'समस्या क्या है', kn: 'ಸಮಸ್ಯೆ ಏನು' },
  'the day for the call': { te: 'కాల్ ఏ రోజు కావాలి', hi: 'कॉल किस दिन चाहिए', kn: 'ಕರೆ ಯಾವ ದಿನ ಬೇಕು' },
  'a time for the call that is still ahead (for example morning, or 4 pm)': {
    te: 'కాల్ సమయం, ఇంకా రాని సమయం (ఉదాహరణకు ఉదయం, లేదా సాయంత్రం 4 గంటలు)',
    hi: 'कॉल का समय जो अभी आगे हो (जैसे सुबह, या शाम 4 बजे)',
    kn: 'ಇನ್ನೂ ಬರಬೇಕಿರುವ ಕರೆಯ ಸಮಯ (ಉದಾಹರಣೆಗೆ ಬೆಳಿಗ್ಗೆ, ಅಥವಾ ಸಂಜೆ 4 ಗಂಟೆ)',
  },
  'which crop is affected': { te: 'ఏ పంటకు సమస్య వచ్చింది', hi: 'किस फसल में समस्या है', kn: 'ಯಾವ ಬೆಳೆಗೆ ಸಮಸ್ಯೆ ಬಂದಿದೆ' },
  'what the problem looks like': { te: 'సమస్య ఎలా కనిపిస్తోంది', hi: 'समस्या कैसी दिखती है', kn: 'ಸಮಸ್ಯೆ ಹೇಗೆ ಕಾಣುತ್ತಿದೆ' },
  'which crop': { te: 'ఏ పంట', hi: 'कौन सी फसल', kn: 'ಯಾವ ಬೆಳೆ' },
  'which crop to sell': { te: 'ఏ పంట అమ్మాలి', hi: 'कौन सी फसल बेचनी है', kn: 'ಯಾವ ಬೆಳೆ ಮಾರಬೇಕು' },
  'how much to sell': { te: 'ఎంత అమ్మాలి', hi: 'कितनी बेचनी है', kn: 'ಎಷ್ಟು ಮಾರಬೇಕು' },
  'the unit (kilos, quintals, tons, bags or crates)': {
    te: 'కొలత (కిలోలు, క్వింటాళ్లు, టన్నులు, బస్తాలు లేదా పెట్టెలు)',
    hi: 'इकाई (किलो, क्विंटल, टन, बोरी या क्रेट)',
    kn: 'ಅಳತೆ (ಕಿಲೋ, ಕ್ವಿಂಟಾಲ್, ಟನ್, ಚೀಲ ಅಥವಾ ಕ್ರೇಟ್)',
  },
  "the farmer's village or district (please add it in the profile)": {
    te: 'మీ ఊరు లేదా జిల్లా (ప్రొఫైల్‌లో చేర్చండి)',
    hi: 'आपका गाँव या ज़िला (प्रोफ़ाइल में जोड़िए)',
    kn: 'ನಿಮ್ಮ ಊರು ಅಥವಾ ಜಿಲ್ಲೆ (ಪ್ರೊಫೈಲ್‌ನಲ್ಲಿ ಸೇರಿಸಿ)',
  },
  'which part of the app to open': { te: 'యాప్‌లో ఏ భాగం తెరవాలి', hi: 'ऐप का कौन सा हिस्सा खोलना है', kn: 'ಆಪ್‌ನ ಯಾವ ಭಾಗ ತೆರೆಯಬೇಕು' },
};

const needInputs = (label: string, missing: string[], c?: FarmerContext): ToolExecutionResponse => {
  const lang = c?.languageCode && NEED_DETAILS[c.languageCode] ? c.languageCode : 'en';
  const said = missing.map((m) => (lang === 'en' ? m : MISSING_TEXT[m]?.[lang as 'te' | 'hi' | 'kn'] ?? m));
  return {
    summary:
      `${label} cannot be prepared yet. Missing: ${missing.join(', ')}. ` +
      'Ask the farmer for these, one or two at a time. Do not guess any of them.',
    rawResult: { status: 'needs_input', missing },
    status: 'needs_input',
    farmerMessage: NEED_DETAILS[lang].start + said.join(', ') + NEED_DETAILS[lang].end,
  };
};

const CONFIRM_NOTE =
  'It is NOT sent yet. Tell the farmer the main details in one or two sentences and ask them to check the card ' +
  'and say yes or tap Confirm to send it. Never say it is booked, sent or confirmed.';

/** Said when no AI is free to phrase the reply, in the farmer's language. */
const READY_FOR_FARMER: Record<string, string> = {
  en: 'I have filled in your request. Please check the card, then say yes or tap Confirm to send it.',
  te: 'మీ అభ్యర్థన సిద్ధం చేశాను. కార్డు చూసి, సరే అని చెప్పండి లేదా నిర్ధారించండి నొక్కండి.',
  hi: 'आपका अनुरोध भर दिया है। कार्ड देखकर हाँ बोलिए या पक्का करें दबाइए।',
  kn: 'ನಿಮ್ಮ ವಿನಂತಿ ಸಿದ್ಧಮಾಡಿದ್ದೇನೆ. ಕಾರ್ಡ್ ನೋಡಿ, ಹೌದು ಎನ್ನಿ ಅಥವಾ ಖಚಿತಪಡಿಸಿ ಒತ್ತಿ.',
};
const OPEN_FOR_FARMER: Record<string, string> = {
  en: 'Tap Open below to go there.',
  te: 'అక్కడికి వెళ్లడానికి కింద తెరవండి నొక్కండి.',
  hi: 'वहाँ जाने के लिए नीचे खोलें दबाइए।',
  kn: 'ಅಲ್ಲಿಗೆ ಹೋಗಲು ಕೆಳಗೆ ತೆರೆಯಿರಿ ಒತ್ತಿ.',
};
const inLanguage = (table: Record<string, string>, c?: FarmerContext): string => table[c?.languageCode || 'en'] || table.en;

// ---------------------------------------------------------------- dates (India time)

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** YYYY-MM-DD in India, [offsetDays] from today. */
export function indiaDate(offsetDays = 0, now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS + offsetDays * 86400000).toISOString().slice(0, 10);
}

/** A day the farmer asked for: "today", "tomorrow" or YYYY-MM-DD, from today up to 90 days ahead. */
export function parseDay(v: unknown, now = Date.now()): string | undefined {
  if (!present(v)) return undefined;
  const s = String(v).trim().toLowerCase();
  if (s === 'today') return indiaDate(0, now);
  if (s === 'tomorrow') return indiaDate(1, now);
  if (s === 'day after tomorrow') return indiaDate(2, now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return undefined;
  return s >= indiaDate(0, now) && s <= indiaDate(90, now) ? s : undefined;
}

const SLOT_TIMES: Record<string, string> = { morning: '10:00', afternoon: '14:00', evening: '17:00' };

/** India time "HH:MM" (or morning/afternoon/evening) on [day] as an ISO instant; undefined if past. */
export function indiaDateTime(day: string, time: unknown, now = Date.now()): string | undefined {
  if (!present(time)) return undefined;
  const t = SLOT_TIMES[String(time).trim().toLowerCase()] ?? String(time).trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return undefined;
  const instant = Date.parse(`${day}T${m[1].padStart(2, '0')}:${m[2]}:00+05:30`);
  return Number.isFinite(instant) && instant > now ? new Date(instant).toISOString() : undefined;
}

// ---------------------------------------------------------------- helpers

const placeOf = (c: FarmerContext): string =>
  [c.village, c.district, c.state].filter(present).join(', ');

const LANGUAGE_NAMES: Record<string, string> = { te: 'Telugu', kn: 'Kannada', hi: 'Hindi', en: 'English' };

const ready = (action: Omit<ServiceAction, 'id' | 'kind'>, what: string, context: FarmerContext): ToolExecutionResponse => {
  const full: ServiceAction = { id: randomUUID(), kind: 'submit', ...action };
  return {
    summary: `${what} is ready on a card for the farmer to confirm: ${full.details.map((d) => `${d.key} ${d.value}`).join('; ')}. ${CONFIRM_NOTE}`,
    status: 'ok',
    farmerMessage: inLanguage(READY_FOR_FARMER, context),
    action: full,
  };
};

const LABOUR_TASKS = [
  'PLOUGHING', 'SOWING', 'TRANSPLANTING', 'WEEDING', 'SPRAYING',
  'HARVESTING', 'IRRIGATION', 'PRUNING', 'LOADING_UNLOADING', 'FENCING', 'OTHER',
];

const SELL_UNITS = ['kg', 'quintal', 'ton', 'bag', 'crate'];

/**
 * App sections KM 360 can open, and their screens. Keep in step with the app's routes.
 * Not the Farm Machinery and Farm Labour screens: they list sample providers, not registered ones.
 */
export const APP_SECTIONS: Record<string, string> = {
  EXPERT_CALL: '/consultation',
  MY_EXPERT_CALLS: '/consultation/history',
  DISEASE_HELP: '/disease-help',
  FERTILIZER_GUIDE: '/fertilizer-guide',
  ORCHARD_PLANNING: '/orchard/survey',
  SELL_CROP: '/crop-buying-selling/list-crop',
  BUY_CROP: '/crop-buying-selling/find-crops',
  CROP_MARKET: '/crop-buying-selling',
  WEATHER: '/weather',
  FARM_RECORDS: '/farm-records',
  VIDEOS: '/videos',
  MY_REQUESTS: '/activity',
  NOTIFICATIONS: '/notifications',
  PROFILE: '/profile',
};

export const openSection = (section: string): ServiceAction => ({
  id: randomUUID(),
  kind: 'open',
  service: section === 'MACHINERY' ? 'MACHINERY' : 'APP_SECTION',
  details: [{ key: 'section', value: section }],
  route: APP_SECTIONS[section],
});

// ---------------------------------------------------------------- tools

export const serviceActionTools: AgentTool[] = [
  {
    name: 'book_labour',
    description:
      'Prepares a farm labour request (workers for weeding, sowing, harvesting and so on) for the farmer to confirm. ' +
      'Ask for the type of work, how many workers and the start day first. Nothing is sent until the farmer confirms the card.',
    parameters: {
      type: 'object',
      properties: {
        taskType: { type: 'string', description: 'Type of work', enum: LABOUR_TASKS },
        labourersRequired: { type: 'number', description: 'Number of workers needed' },
        startDate: { type: 'string', description: 'Start day: "today", "tomorrow" or YYYY-MM-DD' },
        durationDays: { type: 'number', description: 'Number of days of work (default 1)' },
        cropType: { type: 'string', description: 'Crop the work is for' },
        landAcres: { type: 'number', description: 'Acres to work on' },
      },
      required: ['taskType', 'labourersRequired', 'startDate'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const task = present(args.taskType) ? String(args.taskType).toUpperCase().replace(/\s+/g, '_') : undefined;
      const workers = num(args.labourersRequired);
      const day = parseDay(args.startDate);
      const missing: string[] = [];
      if (!task || !LABOUR_TASKS.includes(task)) missing.push('type of work (weeding, sowing, spraying, harvesting…)');
      if (workers === undefined || workers < 1 || workers > 200) missing.push('number of workers needed');
      if (!day) missing.push('the day work should start (today or a date within three months)');
      if (missing.length) return needInputs('The labour request', missing, context);

      const days = Math.max(1, Math.min(60, Math.round(num(args.durationDays) ?? 1)));
      const acres = num(args.landAcres) ?? num(context.landAcres);
      const crop = present(args.cropType) ? String(args.cropType) : context.primaryCrop;
      const place = placeOf(context);
      const details = [
        { key: 'task', value: task! },
        { key: 'workers', value: String(Math.round(workers!)) },
        { key: 'startDate', value: day! },
        { key: 'days', value: String(days) },
        ...(crop ? [{ key: 'crop', value: crop }] : []),
        ...(acres ? [{ key: 'acres', value: String(acres) }] : []),
        ...(place ? [{ key: 'place', value: place }] : []),
      ];
      return ready(
        {
          service: 'LABOUR',
          details,
          path: '/labour-requests',
          body: {
            taskType: task,
            labourersRequired: Math.round(workers!),
            preferredStartDate: day,
            durationDays: days,
            ...(crop ? { cropType: crop } : {}),
            ...(acres ? { landAcres: acres } : {}),
            urgency: day! <= indiaDate(1) ? 'URGENT' : 'NORMAL',
            notes: `Requested by talking to KM 360.${place ? ` Farm: ${place}.` : ''}`,
          },
        },
        'A labour request',
        context
      );
    },
  },

  {
    name: 'book_expert_call',
    description:
      'Prepares a call with a Kissan Mithar agriculture expert for the farmer to confirm. Ask what the problem is ' +
      'and when they want the call (day and time). Use when the farmer wants to talk to an expert, or the problem needs one.',
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'What the farmer wants help with, in a few words' },
        date: { type: 'string', description: 'Day of the call: "today", "tomorrow" or YYYY-MM-DD' },
        time: { type: 'string', description: 'Time in India, HH:MM 24-hour, or morning / afternoon / evening' },
        mode: { type: 'string', description: 'VOICE (phone call, default), VIDEO or CHAT', enum: ['VOICE', 'VIDEO', 'CHAT'] },
      },
      required: ['topic', 'date', 'time'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const topic = present(args.topic) ? String(args.topic).trim().slice(0, 200) : undefined;
      const day = parseDay(args.date);
      const at = day ? indiaDateTime(day, args.time) : undefined;
      const missing: string[] = [];
      if (!topic || topic.length < 2) missing.push('what the problem is');
      if (!day) missing.push('the day for the call');
      else if (!at) missing.push('a time for the call that is still ahead (for example morning, or 4 pm)');
      if (missing.length) return needInputs('The expert call', missing, context);

      const mode = ['VOICE', 'VIDEO', 'CHAT'].includes(String(args.mode).toUpperCase()) ? String(args.mode).toUpperCase() : 'VOICE';
      const when = new Date(at!).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
      return ready(
        {
          service: 'EXPERT_CALL',
          details: [
            { key: 'topic', value: topic! },
            { key: 'when', value: when },
            { key: 'mode', value: mode },
          ],
          path: '/consultations',
          body: {
            mode,
            category: topic!.slice(0, 80),
            scheduledAt: at,
            language: LANGUAGE_NAMES[context.languageCode] || 'English',
            notes: `Booked by talking to KM 360: ${topic}`,
          },
        },
        'An expert call',
        context
      );
    },
  },

  {
    name: 'request_disease_help',
    description:
      'Prepares a crop disease help request for the Kissan Mithar experts, for the farmer to confirm. The leaf photo the ' +
      'farmer sent in this chat goes with it. Use when the farmer wants an expert to look at a sick crop, or the photo check was unsure.',
    parameters: {
      type: 'object',
      properties: {
        cropType: { type: 'string', description: 'The sick crop' },
        symptoms: { type: 'string', description: 'What the farmer sees, in their words' },
        affectedPart: { type: 'string', description: 'LEAF, STEM, FRUIT, ROOT or WHOLE_PLANT' },
        cropAge: { type: 'string', description: 'How old the crop is, for example "45 days"' },
      },
      required: ['cropType', 'symptoms'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const crop = present(args.cropType) ? String(args.cropType) : context.primaryCrop;
      const symptoms = present(args.symptoms) ? String(args.symptoms).trim().slice(0, 500) : undefined;
      const missing: string[] = [];
      if (!crop) missing.push('which crop is affected');
      if (!symptoms) missing.push('what the problem looks like');
      if (missing.length) return needInputs('The disease help request', missing, context);

      const part = present(args.affectedPart) ? String(args.affectedPart).toUpperCase() : undefined;
      return ready(
        {
          service: 'DISEASE_HELP',
          details: [
            { key: 'crop', value: crop! },
            { key: 'problem', value: symptoms! },
            ...(part ? [{ key: 'part', value: part }] : []),
            ...(present(args.cropAge) ? [{ key: 'cropAge', value: String(args.cropAge) }] : []),
          ],
          path: '/disease-requests',
          attachPhoto: true,
          body: {
            cropType: crop,
            symptomDescription: symptoms,
            ...(part ? { affectedPart: part } : {}),
            ...(present(args.cropAge) ? { cropAge: String(args.cropAge) } : {}),
            photos: [],
            notes: 'Sent by talking to KM 360.',
          },
        },
        'A disease help request',
        context
      );
    },
  },

  {
    name: 'request_fertilizer_plan',
    description:
      'Prepares a request for a personal fertilizer plan from the Kissan Mithar experts, for the farmer to confirm. ' +
      'Use when the farmer wants an expert-made plan for their field (not just a quick answer).',
    parameters: {
      type: 'object',
      properties: {
        cropType: { type: 'string', description: 'Crop' },
        cropAge: { type: 'string', description: 'How old the crop is, for example "30 days" or "before sowing"' },
        landAcres: { type: 'number', description: 'Acres' },
        issue: { type: 'string', description: 'What the farmer wants help with' },
      },
      required: ['cropType'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const crop = present(args.cropType) ? String(args.cropType) : context.primaryCrop;
      if (!crop) return needInputs('The fertilizer plan request', ['which crop'], context);
      const acres = num(args.landAcres) ?? num(context.landAcres);
      const issue = present(args.issue) ? String(args.issue).trim().slice(0, 500) : undefined;
      return ready(
        {
          service: 'FERTILIZER_PLAN',
          details: [
            { key: 'crop', value: crop },
            ...(present(args.cropAge) ? [{ key: 'cropAge', value: String(args.cropAge) }] : []),
            ...(acres ? [{ key: 'acres', value: String(acres) }] : []),
            ...(issue ? [{ key: 'problem', value: issue }] : []),
          ],
          path: '/fertilizer-requests',
          attachPhoto: true,
          body: {
            cropType: crop,
            ...(present(args.cropAge) ? { cropAge: String(args.cropAge) } : {}),
            ...(acres ? { landAcres: acres } : {}),
            ...(context.soilType ? { soilType: context.soilType } : {}),
            ...(issue ? { issueDescription: issue } : {}),
            photos: [],
            notes: 'Sent by talking to KM 360.',
          },
        },
        'A fertilizer plan request',
        context
      );
    },
  },

  {
    name: 'sell_crop',
    description:
      'Prepares a listing to sell the farmer\'s harvest on Kissan Mithar Agri Bazaar, for the farmer to confirm. ' +
      'Ask for the crop and quantity; the price is optional (buyers can quote). Never suggest a price yourself.',
    parameters: {
      type: 'object',
      properties: {
        productName: { type: 'string', description: 'Crop or produce to sell' },
        variety: { type: 'string', description: 'Variety, if the farmer said it' },
        quantity: { type: 'number', description: 'How much' },
        unit: { type: 'string', description: 'Unit of the quantity', enum: SELL_UNITS },
        pricePerUnit: { type: 'number', description: 'Asking price in rupees per unit, only if the farmer said it' },
      },
      required: ['productName', 'quantity', 'unit'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const product = present(args.productName) ? String(args.productName).trim() : undefined;
      const qty = num(args.quantity);
      const unit = present(args.unit) ? String(args.unit).toLowerCase() : undefined;
      const missing: string[] = [];
      if (!product) missing.push('which crop to sell');
      if (qty === undefined || qty <= 0) missing.push('how much to sell');
      if (!unit || !SELL_UNITS.includes(unit)) missing.push('the unit (kilos, quintals, tons, bags or crates)');
      if (!placeOf(context)) missing.push('the farmer\'s village or district (please add it in the profile)');
      if (missing.length) return needInputs('The crop listing', missing, context);

      const price = num(args.pricePerUnit);
      return ready(
        {
          service: 'SELL_CROP',
          details: [
            { key: 'crop', value: product! + (present(args.variety) ? ` (${args.variety})` : '') },
            { key: 'quantity', value: `${qty} ${unit}` },
            { key: 'price', value: price !== undefined && price > 0 ? `₹${price} per ${unit}` : 'buyers will quote' },
            { key: 'place', value: placeOf(context) },
          ],
          path: '/agri-bazaar/listings',
          body: {
            productName: product,
            ...(present(args.variety) ? { variety: String(args.variety) } : {}),
            maxQuantity: qty,
            quantityUnit: unit,
            ...(price !== undefined && price > 0 ? { price, priceUnit: `per ${unit}` } : {}),
            locationType: 'MANUAL',
            ...(context.village ? { village: context.village } : {}),
            ...(context.district ? { district: context.district } : {}),
            ...(context.state ? { state: context.state } : {}),
            notes: 'Listed by talking to KM 360.',
          },
        },
        'A crop listing',
        context
      );
    },
  },

  {
    name: 'open_app_section',
    description:
      'Opens a section of the Kissan Mithar app for the farmer: expert calls and their ' +
      'history, disease help, fertilizer guide, orchard planning, selling or buying crops, weather, farm records, videos, ' +
      'my requests, notifications or profile. Use when the farmer wants to see or do something there that this chat cannot do.',
    parameters: {
      type: 'object',
      properties: {
        section: { type: 'string', description: 'The section to open', enum: Object.keys(APP_SECTIONS) },
      },
      required: ['section'],
    },
    execute: async (args: any, context: FarmerContext): Promise<ToolExecutionResponse> => {
      const section = present(args.section) ? String(args.section).toUpperCase() : '';
      if (!APP_SECTIONS[section]) return needInputs('Opening the app', ['which part of the app to open'], context);
      return {
        summary: `A button to open the ${section.toLowerCase().replace(/_/g, ' ')} section is shown under your reply. Tell the farmer to tap Open.`,
        status: 'ok',
        farmerMessage: inLanguage(OPEN_FOR_FARMER, context),
        action: openSection(section),
      };
    },
  },
];
