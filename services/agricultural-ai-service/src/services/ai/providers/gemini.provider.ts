import axios from 'axios';
import { LLMProvider, LLMResponse } from './provider.interface.js';
import { LLMMessage, AgentTool } from '../types.js';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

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
    systemPrompt?: string
  ): Promise<LLMResponse> {
    if (!this.isAvailable()) {
      throw new Error('Gemini API key is not configured');
    }

    const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    // The key goes in a header, never the URL (URLs end up in logs). AI Studio's newer "AQ." keys
    // require the header; older "AIza" keys accept it too.
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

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
        temperature: 0.2, // Low temperature for high agronomic precision
        // Newer Flash models can spend part of this on internal reasoning before the visible reply.
        maxOutputTokens: 2048,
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

    try {
      const response = await axios.post(url, body, {
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        timeout: 20000,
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
