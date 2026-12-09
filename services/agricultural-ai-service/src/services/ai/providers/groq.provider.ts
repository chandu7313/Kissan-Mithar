import axios from 'axios';
import { GenerateOptions, LLMProvider, LLMResponse } from './provider.interface.js';
import { LLMMessage, AgentTool } from '../types.js';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';

export const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_TIMEOUT_MS = 8000;

/**
 * Backup AI (Groq, OpenAI-compatible chat API with tool calling) for when Gemini is busy.
 * The key goes in the Authorization header and is never logged.
 */
export class GroqProvider implements LLMProvider {
  name = 'Groq';

  isAvailable(): boolean {
    return Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.length > 5);
  }

  async generateResponse(
    messages: LLMMessage[],
    tools?: AgentTool[],
    systemPrompt?: string,
    opts?: GenerateOptions
  ): Promise<LLMResponse> {
    if (!this.isAvailable()) throw new Error('Groq API key is not configured');
    const model = env.GROQ_MODEL;

    const body: any = {
      model,
      temperature: 0.4,
      max_completion_tokens: 2048,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        ...messages
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({ role: m.role, content: m.content })),
      ],
    };
    // gpt-oss models reason before answering; keep it short so the farmer is not kept waiting.
    if (/gpt-oss/.test(model)) body.reasoning_effort = 'low';
    if (tools && tools.length > 0) {
      body.tools = tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: { type: 'object', properties: t.parameters.properties, required: t.parameters.required || [] },
        },
      }));
      body.tool_choice = 'auto';
    }

    try {
      const response = await axios.post(GROQ_CHAT_URL, body, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.GROQ_API_KEY}` },
        timeout: Math.min(GROQ_TIMEOUT_MS, opts?.timeoutMs ?? GROQ_TIMEOUT_MS),
      });
      const msg = response.data?.choices?.[0]?.message || {};
      const toolCalls = (msg.tool_calls || [])
        .filter((tc: any) => tc?.function?.name)
        .map((tc: any) => {
          let args: any = {};
          try { args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}; } catch { args = {}; }
          return { name: tc.function.name, arguments: args };
        });
      return {
        content: String(msg.content || '').trim(),
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        tokensUsed: response.data?.usage?.total_tokens || 0,
      };
    } catch (error: any) {
      logger.error({ model, status: error?.response?.status, err: error?.response?.data || error?.message }, '[GroqProvider] API Call Failed');
      throw error;
    }
  }
}
