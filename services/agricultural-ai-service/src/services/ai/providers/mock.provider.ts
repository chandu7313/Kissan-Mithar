import { LLMProvider, LLMResponse } from './provider.interface.js';
import { LLMMessage, AgentTool } from '../types.js';
import { detectMlIntent, extractFarmInputs, mergeFarmInputs, mlToolArgs } from '../farm-inputs.js';

export class MockAgronomicProvider implements LLMProvider {
  name = 'Agronomic Rule Engine (Offline Fallback)';

  isAvailable(): boolean {
    return true; // Always available as resilient fallback
  }

  async generateResponse(
    messages: LLMMessage[],
    tools?: AgentTool[],
    _systemPrompt?: string
  ): Promise<LLMResponse> {
    const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content.toLowerCase() || '';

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
            toolCalls: [{ name: 'book_labour', arguments: {} }], // task and head-count must come from the farmer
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
    if (lastUserMsg.includes('yellow') || lastUserMsg.includes('leaves') || lastUserMsg.includes('akulu') || lastUserMsg.includes('peela')) {
      return {
        content: `ఆకులు పసుపు రంగులోకి మారడానికి అనేక కారణాలు ఉండవచ్చు (పోషకాల లోపం, తెగుళ్లు, నీటి సమస్య). ప్రస్తుతం నేను కచ్చితమైన కారణం చెప్పలేను.

దయచేసి పగటి వెలుగులో ఆకు స్పష్టమైన ఫోటో తీసి పంపండి, లేదా మీ సమీప వ్యవసాయ విస్తరణ అధికారి (AEO) / కృషి విజ్ఞాన కేంద్రాన్ని (KVK) సంప్రదించండి. నిర్ధారణ లేకుండా మందులు పిచికారీ చేయవద్దు.

I can't tell the cause of yellow leaves from text alone. Please send a clear daylight photo of the leaf, or ask your nearest AEO/KVK, before spraying anything.`,
      };
    }

    return {
      content: 'నమస్కారం! మీ పంట లేదా పొలం సంబంధిత వివరాలు చెప్పండి. విత్తనాలు, ఎరువులు, తెగుళ్ల నివారణ, ట్రాక్టర్ లేదా కూలీల బుకింగ్ గురించి నేను సహాయం చేయగలను.\n\nNamaste! Tell me what you need help with on your farm.',
    };
  }
}
