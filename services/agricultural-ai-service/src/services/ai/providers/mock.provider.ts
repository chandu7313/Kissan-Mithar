import { GenerateOptions, LLMProvider, LLMResponse } from './provider.interface.js';
import { LLMMessage, AgentTool } from '../types.js';
import { IntentService, LangCode, normalizeLanguage } from '../intent.service.js';
import { detectMlIntent, extractFarmInputs, mergeFarmInputs, mlToolArgs } from '../farm-inputs.js';

/** Fixed replies of the offline fallback, in each supported language. Plain spoken sentences (they may be read aloud). */
export const OFFLINE_TEXT: Record<LangCode, { yellowLeaves: string; greeting: string }> = {
  te: {
    yellowLeaves: 'ఆకులు పసుపు రంగులోకి మారడానికి చాలా కారణాలు ఉండొచ్చు, పోషకాల లోపం, తెగులు లేదా నీటి సమస్య. ఇప్పుడు నేను కచ్చితమైన కారణం చెప్పలేను. పగటి వెలుగులో ఆకు స్పష్టమైన ఫోటో తీసి పంపండి, లేదా మీ దగ్గరలోని వ్యవసాయ అధికారిని లేదా కృషి విజ్ఞాన కేంద్రాన్ని అడగండి. కారణం తెలియకుండా మందు పిచికారీ చేయకండి.',
    greeting: 'నమస్కారం అండి. మీ పంట గురించి చెప్పండి, ఏ సమస్య ఉంది? విత్తనాలు, ఎరువులు, తెగుళ్లు, నీటి తడులు, మార్కెట్ ధరల గురించి నేను సహాయం చేస్తాను.',
  },
  kn: {
    yellowLeaves: 'ಎಲೆಗಳು ಹಳದಿಯಾಗಲು ಹಲವು ಕಾರಣಗಳಿರಬಹುದು, ಪೋಷಕಾಂಶ ಕೊರತೆ, ರೋಗ ಅಥವಾ ನೀರಿನ ಸಮಸ್ಯೆ. ಈಗ ನಾನು ನಿಖರ ಕಾರಣ ಹೇಳಲಾರೆ. ಹಗಲು ಬೆಳಕಿನಲ್ಲಿ ಎಲೆಯ ಸ್ಪಷ್ಟ ಫೋಟೋ ತೆಗೆದು ಕಳುಹಿಸಿ, ಅಥವಾ ನಿಮ್ಮ ಹತ್ತಿರದ ಕೃಷಿ ಅಧಿಕಾರಿ ಅಥವಾ ಕೃಷಿ ವಿಜ್ಞಾನ ಕೇಂದ್ರವನ್ನು ಕೇಳಿ. ಕಾರಣ ತಿಳಿಯದೆ ಔಷಧಿ ಸಿಂಪಡಿಸಬೇಡಿ.',
    greeting: 'ನಮಸ್ಕಾರ. ನಿಮ್ಮ ಬೆಳೆಯ ಬಗ್ಗೆ ಹೇಳಿ, ಏನು ಸಮಸ್ಯೆ ಇದೆ? ಬೀಜ, ಗೊಬ್ಬರ, ರೋಗ, ನೀರಾವರಿ, ಮಾರುಕಟ್ಟೆ ಬೆಲೆಗಳ ಬಗ್ಗೆ ನಾನು ಸಹಾಯ ಮಾಡುತ್ತೇನೆ.',
  },
  hi: {
    yellowLeaves: 'पत्ते पीले होने के कई कारण हो सकते हैं, जैसे पोषक तत्वों की कमी, रोग या पानी की समस्या। अभी मैं पक्का कारण नहीं बता सकता। दिन की रोशनी में पत्ते की साफ़ फ़ोटो भेजिए, या अपने नज़दीकी कृषि अधिकारी या कृषि विज्ञान केंद्र से पूछिए। कारण जाने बिना दवा का छिड़काव मत कीजिए।',
    greeting: 'नमस्ते जी। अपनी फसल के बारे में बताइए, क्या समस्या है? बीज, खाद, रोग, सिंचाई और मंडी भाव के बारे में मैं मदद करूँगा।',
  },
  en: {
    yellowLeaves: 'Leaves can turn yellow for many reasons, like a nutrient shortage, a disease or a water problem, so I cannot tell the cause from text alone. Please send a clear daylight photo of the leaf, or ask your nearest agriculture officer or Krishi Vigyan Kendra. Please do not spray anything before the cause is known.',
    greeting: 'Namaste. Tell me about your crop, what problem are you facing? I can help with seeds, fertilizer, pests and diseases, watering and market prices.',
  },
};

const LABOUR_TASK_WORDS: Array<[RegExp, string]> = [
  [/weed|kalupu|nidai|nirai/, 'WEEDING'],
  [/harvest|kota|katai|koyl/, 'HARVESTING'],
  [/spray|pichikari|chidkav/, 'SPRAYING'],
  [/transplant|naatu|natlu|ropai/, 'TRANSPLANTING'],
  [/sow|vittu|buvai|bitt/, 'SOWING'],
  [/plough|plow|dukki|jutai/, 'PLOUGHING'],
];

/** Worker count, kind of work and start day from a typed labour request (English or English letters). */
export function labourArgsFrom(text: string): Record<string, unknown> {
  const t = text.toLowerCase();
  const args: Record<string, unknown> = {};
  const count = /(\d{1,3})\s*(?:workers?|coolies?|cooli|kooli|labou?rers?|people|persons?|members|mazdoor|majdoor|log|mandi)\b/.exec(t);
  if (count) args.labourersRequired = Number(count[1]);
  const task = LABOUR_TASK_WORDS.find(([re]) => re.test(t));
  if (task) args.taskType = task[1];
  if (/\b(tomorrow|repu|kal|naale)\b/.test(t)) args.startDate = 'tomorrow';
  else if (/\b(today|eeroju|ivala|aaj)\b/.test(t)) args.startDate = 'today';
  return args;
}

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

      if (lastUserMsg.includes('labour') || lastUserMsg.includes('cooli') || lastUserMsg.includes('majdoor') || lastUserMsg.includes('worker')) {
        const labourTool = tools.find((t) => t.name === 'book_labour');
        if (labourTool) {
          return {
            content: 'Here are the labour details I noted.',
            // Only what the farmer actually said; the tool asks for the rest.
            toolCalls: [{ name: 'book_labour', arguments: labourArgsFrom(lastUserMsg) }],
          };
        }
      }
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
    if (/yellow|leaves|akulu|peela|పసుపు|ఆకు|ಹಳದಿ|ಎಲೆ|पीले|पत्त/.test(lastUserMsg)) {
      return { content: OFFLINE_TEXT[lang].yellowLeaves };
    }

    return { content: OFFLINE_TEXT[lang].greeting };
  }
}
