import { createHash } from 'crypto';
import { z } from 'zod';
import { logger } from '../../../config/logger.js';
import { AgentTool, FarmerContext } from '../types.js';
import type { ToolExecutionResponse } from './registry.js';

/**
 * Every tool call from KM 360 goes through here:
 * 1. the arguments are checked against the tool's declared parameters (types, enums, lengths);
 * 2. tools that file a request in the farmer's name need a logged-in farmer;
 * 3. each call has a time limit;
 * 4. one audit line is logged per call (tool, status, time, intent; never the farmer's words).
 * The result is always a ToolExecutionResponse with a status, never a thrown error.
 */

/** Tools that prepare a request sent with the farmer's own login. */
export const NEEDS_LOGIN = new Set(['book_labour', 'book_expert_call', 'request_disease_help', 'request_fertilizer_plan', 'sell_crop']);

/** Time limit per tool. The ML models and live weather (place lookup, then forecast) are the slow ones. */
export const TOOL_TIMEOUT_MS: Record<string, number> = { get_weather_forecast: 9000 };
export const DEFAULT_TOOL_TIMEOUT_MS = 6000;
export const ML_TOOL_TIMEOUT_MS = 10000;
export const timeoutFor = (name: string) =>
  TOOL_TIMEOUT_MS[name] ?? (name.startsWith('ml_') ? ML_TOOL_TIMEOUT_MS : DEFAULT_TOOL_TIMEOUT_MS);

/** Longest text a model may pass in one argument. */
const MAX_ARG_CHARS = 500;

/** The zod schema for a tool's declared parameters. Unknown arguments are dropped; required ones are left to the tool, which asks the farmer for them. */
export function argsSchema(tool: AgentTool): z.ZodTypeAny {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [key, p] of Object.entries(tool.parameters.properties || {})) {
    let s: z.ZodTypeAny;
    if (p.enum?.length) {
      // Models often change the case of an enum value; accept that, nothing else.
      const values = p.enum;
      s = z.preprocess(
        (v) => (typeof v === 'string' ? values.find((e) => e.toLowerCase() === v.trim().toLowerCase()) ?? v : v),
        z.enum(values as [string, ...string[]]),
      );
    } else if (p.type === 'number' || p.type === 'integer') {
      s = z.preprocess((v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().finite());
    } else if (p.type === 'boolean') {
      s = z.boolean();
    } else if (p.type === 'array') {
      s = z.array(z.union([z.string().max(MAX_ARG_CHARS), z.number()])).max(20);
    } else {
      s = z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string().max(MAX_ARG_CHARS));
    }
    // A model sends null or "" for "not known"; that is the same as leaving it out.
    shape[key] = z.preprocess((v) => (v === null || v === '' ? undefined : v), s.optional());
  }
  return z.object(shape).strip();
}

export interface ToolRunContext {
  farmer: FarmerContext;
  intent?: string;
  sessionId?: string;
  /**
   * Arguments built by KM 360 itself (the leaf photo, a lookup it started), not by a model.
   * They skip the argument check (a photo is far longer than any model argument).
   */
  trusted?: boolean;
}

export const isGuest = (farmerId?: string) => !farmerId || farmerId === 'guest';
const farmerRef = (farmerId?: string) =>
  isGuest(farmerId) ? 'guest' : createHash('sha256').update(String(farmerId)).digest('hex').slice(0, 12);

const invalid = (tool: string, fields: string[]): ToolExecutionResponse => ({
  summary: `${tool} was given values it cannot use for: ${fields.join(', ')}. Ask the farmer for exactly these again. Do not guess them.`,
  status: 'invalid',
  rawResult: { status: 'invalid', fields },
  farmerMessage: `Please tell me ${fields.join(', ')} once more.`,
});

const needsLogin = (tool: string): ToolExecutionResponse => ({
  summary: `${tool} files a request in the farmer's own name, and the farmer is not logged in, so nothing was prepared. Tell them to log in to the Kissan Mithar app first and then ask again. Do not say anything was prepared, sent or booked.`,
  status: 'denied',
  rawResult: { status: 'denied', reason: 'login_required' },
  farmerMessage: 'Please log in to the Kissan Mithar app first, then ask me again and I will prepare the request.',
});

const timedOut = (tool: string): ToolExecutionResponse => ({
  summary: `${tool} took too long to answer and was stopped. Do not guess its result; tell the farmer it is not available right now.`,
  status: 'unavailable',
  rawResult: { status: 'timeout' },
  farmerMessage: 'That information is not available right now. Please try again in a little while.',
});

const failed = (tool: string): ToolExecutionResponse => ({
  summary: `${tool} failed unexpectedly. Do not guess its result; tell the farmer it is unavailable.`,
  status: 'unavailable',
  farmerMessage: 'That information is not available right now. Please try again later or contact your nearest Agricultural Extension Officer (AEO) or KVK.',
});

class ToolTimeout extends Error {}

export async function runTool(tool: AgentTool, rawArgs: unknown, ctx: ToolRunContext): Promise<ToolExecutionResponse> {
  const started = Date.now();
  let result: ToolExecutionResponse;
  let reason: string | undefined;

  if (NEEDS_LOGIN.has(tool.name) && isGuest(ctx.farmer.farmerId)) {
    result = needsLogin(tool.name);
  } else {
    let args: any = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
    let bad: string[] = [];
    if (!ctx.trusted) {
      const parsed = argsSchema(tool).safeParse(args);
      if (parsed.success) args = parsed.data;
      else bad = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? 'input')))];
    }
    if (bad.length) {
      result = invalid(tool.name, bad);
    } else {
      let timer: NodeJS.Timeout | undefined;
      try {
        result = await Promise.race([
          tool.execute(args, ctx.farmer),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new ToolTimeout()), timeoutFor(tool.name));
          }),
        ]);
      } catch (err: any) {
        if (err instanceof ToolTimeout) {
          result = timedOut(tool.name);
          reason = 'timeout';
        } else {
          logger.warn({ err, tool: tool.name }, '[ToolRunner] Tool failed');
          result = failed(tool.name);
          reason = 'error';
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  }

  logger.info({
    event: 'km360.tool',
    tool: tool.name,
    status: result.status || 'ok',
    reason,
    ms: Date.now() - started,
    intent: ctx.intent,
    sessionId: ctx.sessionId,
    farmer: farmerRef(ctx.farmer.farmerId),
    action: result.action ? result.action.kind : undefined,
  }, '[ToolRunner] Tool call');
  return result;
}
