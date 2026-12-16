import axios from 'axios';
import { GenerateOptions, LLMProvider, LLMResponse } from './provider.interface.js';
import { LLMMessage, AgentTool } from '../types.js';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

/**
 * Time limits per call. The API gateway allows the AI service 25 s per request and a chat turn can
 * make two passes, so the main model gets 7 s and the fallback 5 s (12 s per pass at worst). A caller
 * with less time left passes `timeoutMs` and both shrink to fit.
 */
export const PRIMARY_TIMEOUT_MS = 7000;
export const FALLBACK_TIMEOUT_MS = 5000;
/** Not worth starting a call with less time than this. */
export const MIN_CALL_MS = 2000;

/** Busy, rate-limited, failing or slow: worth one try on the fallback model. A bad key or request is not. */
export function isRetryableGeminiError(error: any): boolean {
  const status = error?.response?.status;
  if (status === 429 || (typeof status === 'number' && status >= 500)) return true;
  return !status && ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ERR_CANCELED'].includes(error?.code);
}

/** Gemini's schema uses upper-case type names (OBJECT, STRING, ...); the tool registry uses JSON-schema lower case. */
function toGeminiSchema(schema: any): any {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out: any = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type' && typeof v === 'string') out.type = v.toUpperCase();
    else if (k === 'properties' && v && typeof v === 'object') {
      out.properties = Object.fromEntries(Object.entries(v).map(([name, s]) => [name, toGeminiSchema(s)]));
    } else out[k] = toGeminiSchema(v);
  }
  return out;
}

export class GeminiProvider implements LLMProvider {
  name = 'Google Gemini';

  isAvailable(): boolean {
    return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.length > 5);
  }

  async generateResponse(
    messages: LLMMessage[],
    tools?: AgentTool[],
    systemPrompt?: string,
    opts?: GenerateOptions
  ): Promise<LLMResponse> {
    if (!this.isAvailable()) {
      throw new Error('Gemini API key is not configured');
    }


    // Format contents for Gemini API
    const contents: any[] = [];

    for (const msg of messages) {
      const role = msg.role === 'assistant' ? 'model' : 'user';
      contents.push({
        role,
        parts: [{ text: msg.content }],
      });
    }

    // Format tool declarations if provided
    let functionDeclarations: any[] | undefined = undefined;
    if (tools && tools.length > 0) {
      functionDeclarations = tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: {
          type: 'OBJECT',
          properties: toGeminiSchema(t.parameters.properties),
          required: t.parameters.required || [],
        },
      }));
    }

    const body: any = {
      contents,
      generationConfig: {
        temperature: 0.4, // Low enough for accurate advice, high enough to sound like a person
        // Without a limit Flash "thinks" before every reply: measured 11.6 s and 600 hidden (billed)
        // tokens for a short Telugu answer, against 3.7 s and none at "low", with the same answer.
        thinkingConfig: { thinkingLevel: 'low' },
        maxOutputTokens: 1024,
      },
    };

    if (systemPrompt) {
      body.systemInstruction = {
        parts: [{ text: systemPrompt }],
      };
    }

    if (functionDeclarations && functionDeclarations.length > 0) {
      body.tools = [{ functionDeclarations }];
    }

    const primary = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    const fallback = env.GEMINI_FALLBACK_MODEL;
    const started = Date.now();
    const budget = opts?.timeoutMs ?? PRIMARY_TIMEOUT_MS + FALLBACK_TIMEOUT_MS;
    try {
      return await this.callModel(primary, body, Math.min(PRIMARY_TIMEOUT_MS, budget));
    } catch (error: any) {
      const left = budget - (Date.now() - started);
      if (!fallback || fallback === primary || !isRetryableGeminiError(error) || left < MIN_CALL_MS) throw error;
      logger.warn({ model: primary, fallback, status: error?.response?.status, code: error?.code }, '[GeminiProvider] Main model unavailable, trying fallback model');
      return await this.callModel(fallback, body, Math.min(FALLBACK_TIMEOUT_MS, left));
    }
  }

  /**
   * One structured-output call: [schema] (JSON schema, lower-case types) shapes the answer, which is
   * returned parsed but not yet validated. No fallback model and no retry: callers have their own.
   */
  async generateJson(opts: { model: string; system: string; prompt: string; schema: any; timeoutMs: number }): Promise<{ json: unknown; tokensUsed: number }> {
    if (!this.isAvailable()) throw new Error('Gemini API key is not configured');
    const body = {
      contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
      systemInstruction: { parts: [{ text: opts.system }] },
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: toGeminiSchema(opts.schema),
        thinkingConfig: { thinkingLevel: 'minimal' },
        maxOutputTokens: 400,
      },
    };
    const result = await this.callModel(opts.model, body, opts.timeoutMs);
    return { json: JSON.parse(result.content), tokensUsed: result.tokensUsed || 0 };
  }

  private async callModel(model: string, body: any, timeout: number): Promise<LLMResponse> {
    // The key goes in a header, never the URL (URLs end up in logs). AI Studio's newer "AQ." keys
    // require the header; older "AIza" keys accept it too.
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    try {
      const response = await axios.post(url, body, {
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        timeout,
      });

      const candidate = response.data?.candidates?.[0];
      const parts = candidate?.content?.parts || [];

      let content = '';
      const toolCalls: Array<{ name: string; arguments: any }> = [];

      for (const part of parts) {
        // Reasoning summaries ("thought" parts) are not part of the reply to the farmer.
        if (part.text && !part.thought) {
          content += part.text;
        }
        if (part.functionCall) {
          toolCalls.push({
            name: part.functionCall.name,
            arguments: part.functionCall.args || {},
          });
        }
      }

      return {
        content: content.trim(),
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        tokensUsed: response.data?.usageMetadata?.totalTokenCount || 0,
      };
    } catch (error: any) {
      // Log Google's error body or the message only: the request config (with the key header) is never logged.
      logger.error({ model, status: error?.response?.status, err: error?.response?.data || error?.message }, '[GeminiProvider] API Call Failed');
      throw error;
    }
  }
}
