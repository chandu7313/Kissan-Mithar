import { GenerateOptions, LLMProvider, LLMResponse } from './provider.interface.js';
import { LLMMessage, AgentTool } from '../types.js';
import { IntentService, LangCode, normalizeLanguage } from '../intent.service.js';
import { detectMlIntent, extractFarmInputs, mergeFarmInputs, mlToolArgs } from '../farm-inputs.js';
import { NEED_DETAILS } from '../tools/service-actions.js';

/** Fixed replies of the offline fallback, in each supported language. Plain spoken sentences (they may be read aloud). */
export const OFFLINE_TEXT: Record<LangCode, { yellowLeaves: string; greeting: string; notUnderstood: string; aboutCrop: (crop: string) => string }> = {
  te: {
    yellowLeaves: 'ఆకులు పసుపు రంగులోకి మారడానికి చాలా కారణాలు ఉండొచ్చు, పోషకాల లోపం, తెగులు లేదా నీటి సమస్య. ఇప్పుడు నేను కచ్చితమైన కారణం చెప్పలేను. పగటి వెలుగులో ఆకు స్పష్టమైన ఫోటో తీసి పంపండి, లేదా మీ దగ్గరలోని వ్యవసాయ అధికారిని లేదా కృషి విజ్ఞాన కేంద్రాన్ని అడగండి. కారణం తెలియకుండా మందు పిచికారీ చేయకండి.',
    greeting: 'నమస్కారం అండి. మీ పంట గురించి చెప్పండి, ఏ సమస్య ఉంది? విత్తనాలు, ఎరువులు, తెగుళ్లు, నీటి తడులు, మార్కెట్ ధరల గురించి నేను సహాయం చేస్తాను.',
    notUnderstood: 'క్షమించండి, నాకు పూర్తిగా అర్థం కాలేదు. ఏ పంట, మీకు ఏం కావాలో ఒక్క మాటలో చెప్పండి: కూలీలు, ట్రాక్టర్, మార్కెట్ ధర, వాతావరణం, లేదా తెగులు వచ్చిన పంటకు సహాయం. ఆకు ఫోటో కూడా పంపవచ్చు.',
    aboutCrop: (crop) => `${crop} గురించి మీకు ఏం తెలియాలి: ఎరువులు, పురుగులు, తెగుళ్లు, నీటి తడులు, లేదా మార్కెట్ ధర?`,
  },
  kn: {
    yellowLeaves: 'ಎಲೆಗಳು ಹಳದಿಯಾಗಲು ಹಲವು ಕಾರಣಗಳಿರಬಹುದು, ಪೋಷಕಾಂಶ ಕೊರತೆ, ರೋಗ ಅಥವಾ ನೀರಿನ ಸಮಸ್ಯೆ. ಈಗ ನಾನು ನಿಖರ ಕಾರಣ ಹೇಳಲಾರೆ. ಹಗಲು ಬೆಳಕಿನಲ್ಲಿ ಎಲೆಯ ಸ್ಪಷ್ಟ ಫೋಟೋ ತೆಗೆದು ಕಳುಹಿಸಿ, ಅಥವಾ ನಿಮ್ಮ ಹತ್ತಿರದ ಕೃಷಿ ಅಧಿಕಾರಿ ಅಥವಾ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರವನ್ನು ಕೇಳಿ. ಕಾರಣ ತಿಳಿಯದೆ ಔಷಧಿ ಸಿಂಪಡಿಸಬೇಡಿ.',
    greeting: 'ನಮಸ್ಕಾರ. ನಿಮ್ಮ ಬೆಳೆಯ ಬಗ್ಗೆ ಹೇಳಿ, ಏನು ಸಮಸ್ಯೆ ಇದೆ? ಬೀಜ, ಗೊಬ್ಬರ, ರೋಗ, ನೀರಾವರಿ, ಮಾರುಕಟ್ಟೆ ಬೆಲೆಗಳ ಬಗ್ಗೆ ನಾನು ಸಹಾಯ ಮಾಡುತ್ತೇನೆ.',
    notUnderstood: 'ಕ್ಷಮಿಸಿ, ನನಗೆ ಪೂರ್ತಿ ಅರ್ಥವಾಗಲಿಲ್ಲ. ಯಾವ ಬೆಳೆ, ನಿಮಗೆ ಏನು ಬೇಕು ಎಂದು ಒಂದೇ ಸಾಲಿನಲ್ಲಿ ಹೇಳಿ: ಕೂಲಿಯವರು, ಟ್ರ್ಯಾಕ್ಟರ್, ಮಾರುಕಟ್ಟೆ ಬೆಲೆ, ಹವಾಮಾನ, ಅಥವಾ ರೋಗ ಬಂದ ಬೆಳೆಗೆ ಸಹಾಯ. ಎಲೆಯ ಫೋಟೋ ಕೂಡ ಕಳುಹಿಸಬಹುದು.',
    aboutCrop: (crop) => `${crop} ಬಗ್ಗೆ ನಿಮಗೆ ಏನು ತಿಳಿಯಬೇಕು: ಗೊಬ್ಬರ, ಕೀಟ ಮತ್ತು ರೋಗ, ನೀರಾವರಿ, ಅಥವಾ ಮಾರುಕಟ್ಟೆ ಬೆಲೆ?`,
  },
  hi: {
    yellowLeaves: 'पत्ते पीले होने के कई कारण हो सकते हैं, जैसे पोषक तत्वों की कमी, रोग या पानी की समस्या। अभी मैं पक्का कारण नहीं बता सकता। दिन की रोशनी में पत्ते की साफ़ फ़ोटो भेजिए, या अपने नज़दीकी कृषि अधिकारी या कृषि विज्ञान केंद्र से पूछिए। कारण जाने बिना दवा का छिड़काव मत कीजिए।',
    greeting: 'नमस्ते जी। अपनी फसल के बारे में बताइए, क्या समस्या है? बीज, खाद, रोग, सिंचाई और मंडी भाव के बारे में मैं मदद करूँगा।',
    notUnderstood: 'माफ़ कीजिए, मैं पूरी तरह समझ नहीं पाया। एक लाइन में बताइए कौन सी फसल, और आपको क्या चाहिए: मज़दूर, ट्रैक्टर, मंडी भाव, मौसम, या बीमार फसल के लिए मदद। आप पत्ते की फ़ोटो भी भेज सकते हैं।',
    aboutCrop: (crop) => `${crop} के बारे में आप क्या जानना चाहते हैं: खाद, कीट और रोग, सिंचाई, या मंडी भाव?`,
  },
  en: {
    yellowLeaves: 'Leaves can turn yellow for many reasons, like a nutrient shortage, a disease or a water problem, so I cannot tell the cause from text alone. Please send a clear daylight photo of the leaf, or ask your nearest agriculture officer or Krishi Vigyan Kendra. Please do not spray anything before the cause is known.',
    greeting: 'Namaste. Tell me about your crop, what problem are you facing? I can help with seeds, fertilizer, pests and diseases, watering and market prices.',
    notUnderstood: 'Sorry, I did not fully understand. Please tell me in one line which crop, and what you need: workers, a tractor, the mandi price, the weather, or help with a sick crop. You can also send a photo of the leaf.',
    aboutCrop: (crop) => `What would you like to know about ${crop}: fertilizer, pests and diseases, watering, or the mandi price?`,
  },
};

// English, English letters, then Telugu, Hindi and Kannada script.
const LABOUR_TASK_WORDS: Array<[RegExp, string]> = [
  [/weed|kalupu|nidai|nirai|కలుపు|निराई|ಕಳೆ/, 'WEEDING'],
  [/harvest|kota|katai|koyl|కోత|कटाई|ಕೊಯ್ಲ/, 'HARVESTING'],
  [/spray|pichikari|chidkav|పిచికారీ|छिड़काव|छिडकाव|ಸಿಂಪಡ/, 'SPRAYING'],
  [/transplant|naatu|natlu|ropai|నాట్లు|నాటు|रोपाई|ನಾಟಿ/, 'TRANSPLANTING'],
  [/sow|vittu|buvai|bitt|విత్త|बुवाई|ಬಿತ್ತ/, 'SOWING'],
  [/plough|plow|dukki|jutai|దుక్కి|जुताई|ಉಳುಮೆ|ಉಳುವ/, 'PLOUGHING'],
];

const LABOUR_WORDS = /labou?r|cooli|kooli|majdoor|mazdoor|worker|కూలీ|కూలి|పనివాళ్|मज़दूर|मजदूर|ಕೂಲಿ/;

/** The farmer is asking for farm workers. */
export const asksForLabour = (text: string): boolean => LABOUR_WORDS.test(text.toLowerCase());

/** Worker count, kind of work and start day from a labour request (English, English letters, or Telugu/Hindi/Kannada script). */
export function labourArgsFrom(text: string): Record<string, unknown> {
  const t = text.toLowerCase();
  const args: Record<string, unknown> = {};
  // Non-English words have no \b word edge in a JS regex, so they get their own pattern.
  const count =
    /(\d{1,3})\s*(?:workers?|coolies?|cooli|kooli|labou?rers?|people|persons?|members|mazdoor|majdoor|log|mandi)\b/.exec(t) ||
    /(\d{1,3})\s*(?:మంది|కూలీ|కూలి|मज़दूर|मजदूर|लोग|ಜನ|ಕೂಲಿ)/.exec(t);
  if (count) args.labourersRequired = Number(count[1]);
  const task = LABOUR_TASK_WORDS.find(([re]) => re.test(t));
  if (task) args.taskType = task[1];
  // Hindi कल / आज are also parts of other words (निकल, आजकल), so they must stand alone.
  const hindiWord = (w: string) => new RegExp(`(^|[\\s,.!?।])${w}($|[\\s,.!?।])`).test(t);
  if (/\b(tomorrow|repu|kal|naale)\b/.test(t) || /రేపు|రేపటి|ನಾಳೆ/.test(t) || hindiWord('कल')) args.startDate = 'tomorrow';
  else if (/\b(today|eeroju|ivala|aaj)\b/.test(t) || /ఈ ?రోజు|ఇవాళ|ಇಂದು|ಇವತ್ತು/.test(t) || hindiWord('आज')) args.startDate = 'today';
  return args;
}

/** KM 360's last reply was the "I need a few details first" question, in any language. */
const askedForDetails = (reply: string): boolean => Object.values(NEED_DETAILS).some((d) => reply.startsWith(d.start));

/**
 * The labour request still waiting for details: the farmer's messages from the one that asked for
 * workers up to now, when every KM 360 reply since then asked for missing details. Undefined when
 * there is no such request (none asked, or a card was already made).
 */
export function pendingLabourMessages(messages: LLMMessage[]): string[] | undefined {
  for (let i = messages.length - 2; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant' && !askedForDetails(m.content.trim())) return undefined;
    if (m.role === 'user' && asksForLabour(m.content)) {
      const later = messages.slice(i);
      return later.some((x) => x.role === 'assistant') ? later.filter((x) => x.role === 'user').map((x) => x.content) : undefined;
    }
  }
  return undefined;
}

/** Crops the offline engine can name back to the farmer, with how each language says them. */
const CROPS: Array<{ match: RegExp; name: Record<LangCode, string> }> = [
  { match: /\b(paddy|rice)\b|వరి|धान|ಭತ್ತ/, name: { en: 'paddy', te: 'వరి', hi: 'धान', kn: 'ಭತ್ತ' } },
  { match: /\bcotton\b|పత్తి|कपास|ಹತ್ತಿ/, name: { en: 'cotton', te: 'పత్తి', hi: 'कपास', kn: 'ಹತ್ತಿ' } },
  { match: /\b(chilli|chili|mirchi)\b|మిర్చి|మిరప|मिर्च|ಮೆಣಸಿನ/, name: { en: 'chilli', te: 'మిర్చి', hi: 'मिर्च', kn: 'ಮೆಣಸಿನಕಾಯಿ' } },
  { match: /\b(maize|corn)\b|మొక్కజొన్న|मक्का|ಮೆಕ್ಕೆಜೋಳ/, name: { en: 'maize', te: 'మొక్కజొన్న', hi: 'मक्का', kn: 'ಮೆಕ್ಕೆಜೋಳ' } },
  { match: /\b(groundnut|peanut)\b|వేరుశనగ|వేరుశెనగ|मूंगफली|ಶೇಂಗಾ|ಕಡಲೆಕಾಯಿ/, name: { en: 'groundnut', te: 'వేరుశనగ', hi: 'मूंगफली', kn: 'ಶೇಂಗಾ' } },
  { match: /\btomato(es)?\b|టమాటా|టమోటా|टमाटर|ಟೊಮ್ಯಾಟೊ|ಟೊಮೆಟೊ/, name: { en: 'tomato', te: 'టమాటా', hi: 'टमाटर', kn: 'ಟೊಮ್ಯಾಟೊ' } },
  { match: /\bmangos?(es)?\b|మామిడి|ಮಾವು/, name: { en: 'mango', te: 'మామిడి', hi: 'आम', kn: 'ಮಾವು' } },
  { match: /\bwheat\b|గోధుమ|गेहूं|गेहूँ|ಗೋಧಿ/, name: { en: 'wheat', te: 'గోధుమ', hi: 'गेहूं', kn: 'ಗೋಧಿ' } },
];

export class MockAgronomicProvider implements LLMProvider {
  name = 'Agronomic Rule Engine (Offline Fallback)';

  isAvailable(): boolean {
    return true; // Always available as resilient fallback
  }

  async generateResponse(
    messages: LLMMessage[],
    tools?: AgentTool[],
    _systemPrompt?: string,
    opts?: GenerateOptions
  ): Promise<LLMResponse> {
    const lastUserText = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const lastUserMsg = lastUserText.toLowerCase();
    const lang = normalizeLanguage(opts?.languageCode) || IntentService.detectLanguage(lastUserText);

    // A crop the farmer actually named (never a guessed default)
    const mentionedCrop = ['paddy', 'rice', 'cotton', 'chilli', 'maize', 'groundnut', 'tomato', 'mango', 'wheat'].find((c) => new RegExp(`(^|[^a-z])${c}($|[^a-z])`).test(lastUserMsg));

    // A labour request still waiting for details: everything the farmer said since asking counts.
    const pendingLabour = pendingLabourMessages(messages);
    const labourArgs = () =>
      (pendingLabour ?? [lastUserText]).reduce<Record<string, unknown>>((all, text) => ({ ...all, ...labourArgsFrom(text) }), {});

    // Check if any tool should be triggered based on user intent keywords
    if (tools && tools.length > 0) {
      if (lastUserMsg.includes('mandi') || lastUserMsg.includes('price') || lastUserMsg.includes('dhara') || lastUserMsg.includes('rate')) {
        const mandiTool = tools.find((t) => t.name === 'get_mandi_prices');
        if (mandiTool) {
          return {
            content: 'Here are the mandi prices I found.',
            toolCalls: [{ name: 'get_mandi_prices', arguments: mentionedCrop ? { commodity: mentionedCrop } : {} }], // else the tool uses the profile crop or asks
          };
        }
      }

      // Whole word "rain" only: "rainfall 200" is a crop-model input, not a weather question.
      if (/weather|\brain(ing|s)?\b|varsham|barish/.test(lastUserMsg)) {
        const weatherTool = tools.find((t) => t.name === 'get_weather_forecast');
        if (weatherTool) {
          return {
            content: 'Here is the current weather.',
            toolCalls: [{ name: 'get_weather_forecast', arguments: {} }],
          };
        }
      }

      // Shopping only when the farmer asks to buy; "which fertilizer for my crop" goes to the ML fertilizer model below.
      if (lastUserMsg.includes('buy') || lastUserMsg.includes('kavali') || lastUserMsg.includes('chahiye') || lastUserMsg.includes('pesticide')) {
        const productTool = tools.find((t) => t.name === 'search_products');
        if (productTool) {
          const query = lastUserMsg.includes('dap') ? 'DAP' : lastUserMsg.includes('urea') ? 'Urea' : lastUserMsg.includes('pesticide') ? 'Pesticide' : 'Fertilizer';
          return {
            content: 'Here are matching products from our store.',
            toolCalls: [{ name: 'search_products', arguments: { query } }],
          };
        }
      }

      if (lastUserMsg.includes('tractor') || lastUserMsg.includes('drone') || lastUserMsg.includes('machinery')) {
        const machTool = tools.find((t) => t.name === 'book_machinery');
        if (machTool) {
          return {
            content: 'Here is the machinery availability.',
            toolCalls: [{ name: 'book_machinery', arguments: { machineryType: lastUserMsg.includes('drone') ? 'Drone Sprayer' : 'Tractor' } }],
          };
        }
      }

      if (asksForLabour(lastUserMsg)) {
        const labourTool = tools.find((t) => t.name === 'book_labour');
        if (labourTool) {
          return {
            content: 'Here are the labour details I noted.',
            // Only what the farmer actually said; the tool asks for the rest.
            toolCalls: [{ name: 'book_labour', arguments: labourArgs() }],
          };
        }
      }
    }

    // A reply to KM 360's "I need a few details" question for workers ("weeding", "tomorrow", "4 coolies"):
    // carry on with the same request, keeping everything the farmer said since asking.
    if (pendingLabour && Object.keys(labourArgsFrom(lastUserText)).length && tools?.some((t) => t.name === 'book_labour')) {
      return { content: '', toolCalls: [{ name: 'book_labour', arguments: labourArgs() }] };
    }

    // KM 360 ML models. The question may be in an earlier message ("which crop should I grow?")
    // with the numbers in this one ("N 90 P 42 ..."), so the latest message that names a model
    // decides which one runs, and the values come from all of the farmer's messages.
    if (tools && tools.length > 0) {
      const userTexts = messages.filter((m) => m.role === 'user').map((m) => m.content);
      const latest = userTexts[userTexts.length - 1] || '';
      // An earlier question only carries over when this message supplies values for it.
      const earlier = [...userTexts].reverse().map((t) => detectMlIntent(t)).find(Boolean);
      const mlTool = detectMlIntent(latest) ?? (Object.keys(extractFarmInputs(latest)).length ? earlier : undefined);
      if (mlTool && tools.some((t) => t.name === mlTool)) {
        return {
          content: '',
          toolCalls: [{ name: mlTool, arguments: mlToolArgs(mlTool, mergeFarmInputs(userTexts), latest) }],
        };
      }
    }

    // Offline fallback never diagnoses or gives chemical doses; it can only route the farmer to help.
    let reply = OFFLINE_TEXT[lang].greeting;
    const crop = CROPS.find((c) => c.match.test(lastUserMsg));
    if (/yellow|leaves|akulu|peela|పసుపు|ఆకు|ಹಳದಿ|ಎಲೆ|पीले|पत्त/.test(lastUserMsg)) reply = OFFLINE_TEXT[lang].yellowLeaves;
    else if (crop) reply = OFFLINE_TEXT[lang].aboutCrop(crop.name[lang]); // "paddy" on its own: ask what about it

    // Never say exactly the same thing twice in a row; the farmer already heard it.
    const lastReply = [...messages].slice(0, -1).reverse().find((m) => m.role === 'assistant')?.content.trim();
    if (lastReply && lastReply === reply) reply = OFFLINE_TEXT[lang].notUnderstood;
    return { content: reply };
  }
}
