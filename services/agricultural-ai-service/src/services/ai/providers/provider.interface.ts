import { LLMMessage, AgentTool } from '../types.js';

export interface LLMResponse {
  content: string;
  toolCalls?: Array<{
    name: string;
    arguments: Record<string, any>;
  }>;
  tokensUsed?: number;
}

export interface GenerateOptions {
  /** Most this call may take in total (all retries included). */
  timeoutMs?: number;
  /** Language the reply must be in (used by the offline fallback, which has fixed texts). */
  languageCode?: string;
}

export interface LLMProvider {
  name: string;
  isAvailable(): boolean;
  generateResponse(
    messages: LLMMessage[],
    tools?: AgentTool[],
    systemPrompt?: string,
    opts?: GenerateOptions
  ): Promise<LLMResponse>;
}
