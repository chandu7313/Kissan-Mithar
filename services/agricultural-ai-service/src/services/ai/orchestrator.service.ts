import { prisma } from '../../config/db.js';
import { ChatRequestDto, ChatResponseDto, LLMMessage, ServiceAction, UICard } from './types.js';
import { ContextService } from './context.service.js';
import { IntentService, LANGUAGE_NAMES, LANGUAGE_SCRIPTS, LangCode } from './intent.service.js';
import { GeminiProvider, MIN_CALL_MS } from './providers/gemini.provider.js';
import { MockAgronomicProvider } from './providers/mock.provider.js';
import { GroqProvider } from './providers/groq.provider.js';
import { toSpokenText } from './spoken-text.js';
import { LLMProvider } from './providers/provider.interface.js';
import { agentTools, ToolExecutionResponse } from './tools/registry.js';
import { indiaDate, serviceActionTools } from './tools/service-actions.js';

/** Tools that fill in a request card; while one of them is in play, talk about the card is honest. */
const SERVICE_TOOL_NAMES = new Set(serviceActionTools.map((t) => t.name).filter((n) => n !== 'open_app_section'));
import { RAGService } from './rag.service.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../../middleware/errorHandler.js';
import { LlmBudget } from './limits.service.js';

/**
 * Does the reply tell the farmer a request card is ready (to check, confirm or say yes to)?
 * Card words alone are not enough ("Soil Health Card", "Kisan Credit Card"): it must also ask to confirm.
 */
export function claimsRequestCard(text: string): boolean {
  const t = (text || '')
    .toLowerCase()
    // Government cards farmers ask about are not request cards.
    .replace(/(soil health|health|credit|kcc|ration|aadhaa?r|pan|job)\s+card/g, '')
    .replace(/(हेल्थ|स्वास्थ्य|क्रेडिट|राशन|आधार|जॉब|पैन)\s*कार्ड/g, '')
    .replace(/(హెల్త్|ఆరోగ్య|క్రెడిట్|రేషన్|ఆధార్|జాబ్)\s*కార్డ/g, '')
    .replace(/(ಹೆಲ್ತ್|ಆರೋಗ್ಯ|ಕ್ರೆಡಿಟ್|ರೇಷನ್|ಆಧಾರ್|ಜಾಬ್)\s*ಕಾರ್ಡ/g, '');
  const card = /\bcard\b|కార్డ|कार्ड|ಕಾರ್ಡ/.test(t);
  const confirm = /confirm|say yes|tap|కన్ఫర్మ్|నిర్ధారించ|సరే అని|నొక్క|पुष्टि|कन्फ़र्म|कन्फर्म|पक्का|हाँ बोल|दबा|ಖಚಿತ|ಕನ್ಫರ್ಮ್|ಹೌದು ಎನ್ನಿ|ಒತ್ತಿ/.test(t);
  const booked = /\b(i have|i've) (booked|arranged|scheduled|set up|prepared|filled in)\b/.test(t);
  return (card && confirm) || booked;
}

/** Letters of Indian scripts KM 360 never writes: Bengali, Gurmukhi, Gujarati, Odia, Tamil, Malayalam, Sinhala. */
const STRANGE_SCRIPT = /[\u0980-\u0BFF\u0D00-\u0DFF]/g;
const OUR_SCRIPTS: Record<Exclude<LangCode, 'en'>, RegExp> = { te: /[\u0C00-\u0C7F]/g, kn: /[\u0C80-\u0CFF]/g, hi: /[\u0900-\u097F]/g };

/**
 * What is wrong with how a reply is written, or '' when nothing is. Seen live: a reply to Telugu typed
 * in English letters came back mostly in English letters, with Tamil and Malayalam letters mixed in.
 * - letters from a script KM 360 never uses (any reply);
 * - for Telugu, Kannada or Hindi: letters of one of the other two, or far more English letters than
 *   its own (a few English words such as DAP or Wi-Fi are fine).
 */
export function scriptProblem(text: string, languageCode: LangCode): string {
  const count = (re: RegExp) => (text.match(re) || []).length;
  if (count(STRANGE_SCRIPT)) return 'letters from another script';
  if (languageCode === 'en') return '';
  const own = count(OUR_SCRIPTS[languageCode]);
  const others = (Object.keys(OUR_SCRIPTS) as Array<keyof typeof OUR_SCRIPTS>)
    .filter((l) => l !== languageCode)
    .reduce((n, l) => n + count(OUR_SCRIPTS[l]), 0);
  if (others) return 'letters from another of our scripts';
  if (count(/[A-Za-z]/g) > own * 2) return 'written in English letters';
  return '';
}

/** Said instead of a reply that claimed a request it never made. */
export const NO_CARD_MADE: Record<string, string> = {
  en: 'I could not get that request ready just now. Please tell me once more what you need, and I will fill it in for you to check.',
  te: 'ఇప్పుడే ఆ అభ్యర్థన సిద్ధం చేయలేకపోయాను. మీకు ఏమి కావాలో ఇంకోసారి చెప్పండి, నేను నింపి మీకు చూపిస్తాను.',
  hi: 'अभी वह अनुरोध तैयार नहीं कर पाया। एक बार फिर बताइए आपको क्या चाहिए, मैं भरकर आपको दिखा दूँगा।',
  kn: 'ಈಗ ಆ ವಿನಂತಿಯನ್ನು ಸಿದ್ಧಪಡಿಸಲು ಆಗಲಿಲ್ಲ. ನಿಮಗೆ ಏನು ಬೇಕು ಎಂದು ಇನ್ನೊಮ್ಮೆ ಹೇಳಿ, ನಾನು ತುಂಬಿಸಿ ನಿಮಗೆ ತೋರಿಸುತ್ತೇನೆ.',
};

export class OrchestratorService {
  private static geminiProvider = new GeminiProvider();
  private static groqProvider = new GroqProvider();
  private static fallbackProvider = new MockAgronomicProvider();

  /**
   * Main conversational entrypoint
   */
  static async processMessage(dto: ChatRequestDto): Promise<ChatResponseDto> {
    const startTime = Date.now();
    const { farmerId, message, audioUrl, imageUrl, imageBase64 } = dto;

    // 1. Language & Intent Detection. The farmer's own words choose the reply language; the app's
    //    language setting only decides when the message gives no clue (a photo, "ok", a number).
    const detected = IntentService.classifyIntent(message);
    const language = IntentService.resolveReplyLanguage(message, dto.languageCode);
    const languageCode = language.code;
    const languageName = LANGUAGE_NAMES[languageCode];
    const deadline = startTime + OrchestratorService.TURN_BUDGET_MS;
    const timeLeft = () => deadline - Date.now();

    // 2. Hydrate Farmer Context
    const context = await ContextService.getFarmerContext(farmerId);
    context.languageCode = languageCode;

    // 3. Resolve or Create Conversation Session
    let session = dto.sessionId && !dto.sessionId.startsWith('session_')
      ? await prisma.conversationSession.findUnique({ where: { id: dto.sessionId } })
      : null;

    // A caller may only continue their own conversation. Guests own none, so a supplied id is
    // rejected; 404 (not 403) so session ids cannot be probed. Nothing is written for them.
    if (session && session.farmerId !== farmerId) {
      throw new AppError('Conversation not found', 404);
    }

    // 3b. Recent history of a conversation the farmer is resuming (read before this turn is saved,
    //     so the current message is not duplicated). A brand-new session has none.
    const history: LLMMessage[] = session ? await this.loadHistory(session.id) : [];

    if (!session && farmerId && farmerId !== 'guest') {
      try {
        session = await prisma.conversationSession.create({
          data: {
            farmerId,
            languageCode,
            title: message.slice(0, 35) + '...',
          },
        });
      } catch {
        // In case farmerId is not in DB yet (e.g. dev mock), use a virtual session
        session = {
          id: 'session_' + Date.now(),
          farmerId: farmerId || 'guest',
          languageCode,
          title: message.slice(0, 35),
          isActive: true,
          metadata: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      }
    }

    const sessionId = session?.id || 'session_' + Date.now();

    // 4. Save User Message to Database
    try {
      if (session && session.id && !session.id.startsWith('session_')) {
        await prisma.chatMessage.create({
          data: {
            sessionId: session.id,
            sender: 'USER',
            contentType: imageUrl || imageBase64 ? 'IMAGE' : audioUrl ? 'VOICE' : 'TEXT',
            text: message,
            audioUrl,
            imageUrl,
          },
        });
      }
    } catch (err) {
      logger.warn({ err }, '[Orchestrator] Failed to persist user message');
    }

    // 5. Grounding via Agricultural RAG
    let ragContextText = '';
    const ragStarted = Date.now();
    try {
      const ragHits = await RAGService.queryKnowledge(message, context.primaryCrop);
      if (ragHits && ragHits.length > 0) {
        ragContextText = '\n\nVerified Agricultural Knowledge Base:\n' +
          ragHits.map((h) => `[Source: ${h.sourceName}]\n${h.content}`).join('\n\n');
      }
    } catch {
      // Ignore RAG retrieval failure
    }
    const ragMs = Date.now() - ragStarted;

    // Build System Prompt & History
    const todayLine = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + ` (${indiaDate()})`;
    const realName = context.name && !/^(farmer|guest)$/i.test(context.name.trim()) ? context.name.trim() : '';
    const languageRule = language.sure
      ? `The farmer is talking in ${languageName}. Reply only in ${languageName}, written in ${LANGUAGE_SCRIPTS[languageCode]}, even if earlier messages were in another language. Never mix in letters from any other script.`
      : `Reply in the language the farmer is using (Telugu, Kannada, Hindi or English). If you cannot tell, use ${languageName}. Write Telugu, Kannada and Hindi in their own script, even if the farmer typed them in English letters, and never mix in letters from any other script.`;
    const systemPrompt = `You are KM 360, the farming helper of Kissan Mithar. You talk like a kind, experienced agriculture officer from the farmer's own area, speaking with them on the phone: warm, patient and respectful.

Farmer profile (use it naturally, do not recite it):
- Name: ${realName || 'not known'}
- Location: ${[context.village, context.district, context.state].filter(Boolean).join(', ') || 'not known'}
- Land: ${context.landAcres ? `${context.landAcres} acres` : 'not known'}
- Main crop: ${context.primaryCrop || 'not known'}
- Soil: ${context.soilType || 'not known'}

Language: ${languageRule} Use the simple everyday words village farmers use, not textbook or English-mixed terms (common words like urea, DAP or tractor are fine).

How to talk:
1. Your reply is read aloud. Write plain spoken sentences only: no markdown, no stars or bold, no bullet points, no numbered lists, no headings, no tables, no emojis.
2. Keep it short: one to three short sentences, at most about 40 words. Start with the answer itself. If more detail would help, offer it in a few words instead of listing everything.
   No filler: do not start with "Sure", "Of course" or "Great question", do not repeat the farmer's question, do not explain what you can do, and do not end with lines like "How else can I help?" or "Feel free to ask".
3. Ask at most one question at a time, and only when you need the answer to help.
4. Greet only at the start of a conversation. ${realName ? `You may call the farmer ${realName} now and then, not in every reply.` : 'Do not make up a name for the farmer.'} Be encouraging; never talk down.
5. Say numbers the way people say them, with units (for example "50 kilos per acre").

Safety (always):
6. Never name a crop disease as certain from text alone, and never invent chemical doses. If the diagnosis tool declined, ask for a clear daylight photo of the leaf, or send the farmer to the nearest agriculture officer (AEO) or Krishi Vigyan Kendra.
7. Use only facts from tool results and the verified knowledge base for prices, weather, availability, wages, doses and yields. Never invent them.
8. If a tool says details are missing, ask for exactly those details, one or two at a time. If a tool is unavailable or has no data, say so plainly.
9. You are the farmer's one place for every Kissan Mithar service. You can prepare a labour request, an expert call, a disease help request (with their leaf photo), a fertilizer plan request and a crop listing to sell, and open any section of the app (machinery rental, weather, records and more). Collect what the tool needs by asking, then call it. A prepared request is shown on a card and is only sent when the farmer confirms it, so never say anything is booked, sent or confirmed; ask them to check the card and say yes. A card exists only when you call the tool in this reply: if you did not call one, never mention a card, a prepared request or confirming.
10. Today in India is ${todayLine}. Turn words like "tomorrow" or "next Monday" into dates.${ragContextText}`;

    const messages: LLMMessage[] = this.withCurrentMessage(history, message);

    // 6. AI providers in order: Gemini, then Groq when Gemini is busy, then the offline rule engine.
    const llms: LLMProvider[] = [this.geminiProvider, this.groqProvider].filter((p) => p.isAvailable());

    let reply = '';
    let tokensThisTurn = 0;
    const collectedCards: UICard[] = [];
    const toolsExecuted: string[] = [];
    const toolRuns: Array<{ name: string; output: ToolExecutionResponse }> = [];

    // Time spent in each stage of the turn, for the logs.
    let llmMs = 0;
    let toolsMs = 0;
    const runToolCalls = async (calls: Array<{ name: string; arguments: any }> | undefined) => {
      const toolsStarted = Date.now();
      try {
        await runTools(calls);
      } finally {
        toolsMs += Date.now() - toolsStarted;
      }
    };
    const runTools = async (calls: Array<{ name: string; arguments: any }> | undefined) => {
      for (const tc of calls || []) {
        const matchedTool = agentTools.find((t) => t.name === tc.name);
        if (!matchedTool) continue;
        toolsExecuted.push(tc.name);
        try {
          const output: ToolExecutionResponse = await matchedTool.execute(tc.arguments || {}, context);
          toolRuns.push({ name: tc.name, output });
        } catch (err) {
          logger.warn({ err, tool: tc.name }, '[Orchestrator] Tool failed');
          toolRuns.push({
            name: tc.name,
            output: {
              summary: `${tc.name} failed unexpectedly. Do not guess its result; tell the farmer it is unavailable.`,
              status: 'unavailable',
              farmerMessage: 'That information is not available right now. Please try again later or contact your nearest Agricultural Extension Officer (AEO) or KVK.',
            },
          });
        }
      }
    };

    /** First AI in the chain that answers within the time left; undefined when none does. */
    const askLlms = async (msgs: LLMMessage[], tools: typeof agentTools | undefined, order: LLMProvider[]) => {
      for (const p of order) {
        if (timeLeft() < MIN_CALL_MS) break;
        const llmStarted = Date.now();
        try {
          const result = await p.generateResponse(msgs, tools, systemPrompt, { timeoutMs: timeLeft() - 500, languageCode });
          return { provider: p, result };
        } catch (err: any) {
          logger.warn({ provider: p.name, status: err?.response?.status, code: err?.code }, '[Orchestrator] AI provider failed, trying the next');
        } finally {
          llmMs += Date.now() - llmStarted;
        }
      }
      return undefined;
    };

    let answeredBy: LLMProvider | undefined;
    if (imageBase64) {
      // A photo always goes to the KM 360 disease model; no LLM can pass the image to it.
      await runToolCalls([{
        name: 'ml_predict_disease',
        arguments: { imageBase64, farmer_symptoms: message, crop_name: detected.extractedEntities.crop },
      }]);
    } else {
      let first = await askLlms(messages, agentTools, llms);
      const problem = first && !first.result.toolCalls?.length
        ? (claimsRequestCard(first.result.content) ? 'claimed a request card without calling a tool' : scriptProblem(first.result.content, languageCode))
        : '';
      if (first && problem) {
        // Ask the next AI instead of passing a false or garbled reply on.
        logger.warn({ provider: first.provider.name, problem }, '[Orchestrator] Reply was not usable, asking the next AI');
        const retry = await askLlms(messages, agentTools, llms.filter((p) => p !== first!.provider));
        if (retry) first = retry;
      }
      if (first) {
        answeredBy = first.provider;
        reply = first.result.content;
        tokensThisTurn += first.result.tokensUsed || 0;
        await runToolCalls(first.result.toolCalls);
      } else {
        if (llms.length) logger.warn('[Orchestrator] No AI provider answered, using the offline rule engine');
        const offline = await this.fallbackProvider.generateResponse(messages, agentTools, systemPrompt, { languageCode });
        reply = offline.content;
        await runToolCalls(offline.toolCalls);
      }
    }

    // 7. Auto-run a tool when the intent is clear but the model called none
    if (toolRuns.length === 0) {
      const injected: Array<{ name: string; arguments: any }> = [];
      if (detected.intent === 'MANDI_PRICE') {
        injected.push({ name: 'get_mandi_prices', arguments: { commodity: detected.extractedEntities.crop } });
      } else if (detected.intent === 'WEATHER_INQUIRY') {
        injected.push({ name: 'get_weather_forecast', arguments: {} });
      } else if ((detected.intent === 'COMMERCE_SEARCH' || detected.intent === 'FERTILIZER_GUIDE') && detected.extractedEntities.crop) {
        // Only search for something the farmer actually mentioned. Never push a default product,
        // and never attach a pesticide to a disease question before a diagnosis exists.
        injected.push({ name: 'search_products', arguments: { query: detected.extractedEntities.crop } });
      }
      await runToolCalls(injected);
    }

    const actions: ServiceAction[] = [];
    for (const run of toolRuns) {
      if (run.output.uiCards) collectedCards.push(...run.output.uiCards);
      if (run.output.action) actions.push(run.output.action);
    }

    // 8. Compose the final reply from the tool results (the model never saw them in the first pass).
    //    The AI that answered first goes first (a busy one is not retried), then the others.
    if (toolRuns.length > 0) {
      const resultsBlock = toolRuns
        .map((r) => `- ${r.name} [${r.output.status || 'ok'}]: ${r.output.summary}`)
        .join('\n');
      // If every AI just failed (busy), do not spend the farmer's time asking them again.
      const order = answeredBy ? [answeredBy, ...llms.filter((p) => p !== answeredBy)] : [];
      const composeMessages = this.withCurrentMessage(
        history,
        `${message || '(The farmer sent a leaf photo.)'}\n\n[Tool results. These are the only facts you may use for numbers, prices, availability and advice. Reply to the farmer now in ${languageName}, as plain spoken sentences. Do not call tools.]\n${resultsBlock}`
      );
      let second = timeLeft() >= OrchestratorService.SECOND_PASS_MIN_MS
        ? await askLlms(composeMessages, undefined, order)
        : undefined;
      const problem = second?.result.content ? scriptProblem(second.result.content, languageCode) : '';
      if (second && problem) {
        logger.warn({ provider: second.provider.name, problem }, '[Orchestrator] Reply was not usable, asking the next AI');
        const retry = await askLlms(composeMessages, undefined, order.filter((p) => p !== second!.provider));
        if (retry?.result.content) second = retry;
      }
      if (second?.result.content) {
        reply = second.result.content;
        tokensThisTurn += second.result.tokensUsed || 0;
      } else {
        // No AI to phrase the answer: say plainly what the tools reported.
        reply = toolRuns.map((r) => r.output.farmerMessage).filter(Boolean).join('\n') || reply;
      }
    }
    const serviceToolRan = toolRuns.some((r) => SERVICE_TOOL_NAMES.has(r.name));
    if (!serviceToolRan && claimsRequestCard(reply)) {
      // Never tell the farmer a request is waiting for them when there is none.
      reply = NO_CARD_MADE[languageCode] || NO_CARD_MADE.en;
    }
    if (reply.match(STRANGE_SCRIPT)) {
      // Every AI got it wrong: drop letters no farmer here reads and the voice cannot say.
      logger.warn('[Orchestrator] Reply still had letters from another script; removed them');
      reply = reply.replace(STRANGE_SCRIPT, '').replace(/[ \t]{2,}/g, ' ');
    }
    reply = toSpokenText(reply);

    // Bill the real token usage (all LLM calls this turn) against the caller's and the global daily budgets.
    void LlmBudget.recordTokens(farmerId ?? null, tokensThisTurn);

    // 9. Persist Assistant Reply
    let assistantMessageId = 'msg_' + Date.now();
    try {
      if (session && session.id && !session.id.startsWith('session_')) {
        const saved = await prisma.chatMessage.create({
          data: {
            sessionId: session.id,
            sender: 'ASSISTANT',
            contentType: collectedCards.length > 0 ? 'PRODUCT_CARD' : 'TEXT',
            text: reply,
            uiCards: collectedCards.length > 0 ? (collectedCards as any) : undefined,
            toolCalls: toolsExecuted.length > 0 ? (toolsExecuted as any) : undefined,
            tokensUsed: tokensThisTurn,
          },
        });
        assistantMessageId = saved.id;
      }
    } catch (err) {
      logger.warn({ err }, '[Orchestrator] Failed to persist assistant reply');
    }

    logger.info({
      sessionId,
      intent: detected.intent,
      languageCode,
      toolsCount: toolsExecuted.length,
      cardsCount: collectedCards.length,
      provider: answeredBy?.name ?? (imageBase64 ? 'disease-model' : 'offline'),
      tokens: tokensThisTurn,
      ragMs,
      llmMs,
      toolsMs,
      latencyMs: Date.now() - startTime,
    }, '🌾 [Orchestrator] Turn Completed');

    return {
      sessionId,
      messageId: assistantMessageId,
      reply,
      languageCode,
      detectedIntent: detected.intent,
      uiCards: collectedCards,
      toolCallsExecuted: toolsExecuted,
      actions,
    };
  }

  /** A turn must finish inside the gateway's 25 s; every AI call gets only the time left of this. */
  static readonly TURN_BUDGET_MS = 21000;
  /** Least time worth starting the second (phrasing) pass with. */
  static readonly SECOND_PASS_MIN_MS = 4000;

  /** How many earlier messages of a resumed conversation are sent to the model, and how long each may be. */
  static readonly HISTORY_MESSAGES = 6;
  static readonly HISTORY_CHARS = 600;

  /**
   * Last few text messages of a conversation as LLM turns, oldest first, strictly alternating
   * user/assistant and starting with a user turn (Gemini rejects anything else). Never throws.
   */
  static async loadHistory(sessionId: string): Promise<LLMMessage[]> {
    try {
      const rows = await prisma.chatMessage.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'desc' },
        take: this.HISTORY_MESSAGES,
        select: { sender: true, text: true },
      });
      const turns: LLMMessage[] = [];
      for (const row of [...rows].reverse()) {
        const text = (row.text || '').trim().slice(0, this.HISTORY_CHARS);
        if (!text) continue;
        const role = row.sender === 'ASSISTANT' ? 'assistant' : 'user';
        const last = turns[turns.length - 1];
        if (last && last.role === role) last.content += `\n${text}`;
        else turns.push({ role, content: text });
      }
      while (turns.length > 0 && turns[0].role !== 'user') turns.shift();
      return turns;
    } catch (err) {
      logger.warn({ err }, '[Orchestrator] Could not load conversation history');
      return [];
    }
  }

  /** History plus the new user message, keeping user/assistant turns alternating. */
  static withCurrentMessage(history: LLMMessage[], content: string): LLMMessage[] {
    const turns = history.map((m) => ({ ...m }));
    const last = turns[turns.length - 1];
    if (last && last.role === 'user') last.content += `\n${content}`;
    else turns.push({ role: 'user', content });
    return turns;
  }
}
