export interface LLMMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  toolCallId?: string;
  toolCalls?: Array<{
    id: string;
    function: { name: string; arguments: string };
  }>;
}

export interface AgentToolParam {
  type: string;
  description?: string;
  enum?: string[];
}

export interface AgentTool<TInput = any, TOutput = any> {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, AgentToolParam>;
    required?: string[];
  };
  execute: (args: TInput, context: FarmerContext) => Promise<TOutput>;
}

export interface FarmerContext {
  farmerId: string;
  name: string;
  phoneNumber: string;
  languageCode: string; // 'te', 'hi', 'en'
  village?: string;
  district?: string;
  state?: string;
  landAcres?: number;
  primaryCrop?: string;
  soilType?: string;
  activeCrops?: any[];
  memoryFacts?: Record<string, any>;
  hasConsent?: boolean;
}

export interface UICardAction {
  label: string;
  actionType: 'CART_ADD' | 'QUICK_BUY' | 'VIEW_REPORT' | 'CALL_EXPERT' | 'NAVIGATE';
  payload: Record<string, any>;
}

export interface UICard {
  type: 'PRODUCT_CARD' | 'DIAGNOSIS_CARD' | 'BOOKING_CARD' | 'MANDI_CARD' | 'WEATHER_CARD';
  title?: string;
  data: Record<string, any>;
  actions?: UICardAction[];
}

/**
 * Something KM 360 can do for the farmer in the app, shown as a card under the reply.
 * - 'submit': a filled-in service request. Nothing is sent until the farmer confirms (tap or "yes");
 *   the app then posts `body` to `path` with the farmer's own login.
 * - 'open': opens an app section (`route`) for things that cannot be done from chat.
 */
export interface ServiceAction {
  id: string;
  kind: 'submit' | 'open';
  service:
    | 'LABOUR'
    | 'EXPERT_CALL'
    | 'DISEASE_HELP'
    | 'FERTILIZER_PLAN'
    | 'SELL_CROP'
    | 'MACHINERY'
    | 'APP_SECTION';
  /** What the card shows, as label keys the app translates and plain values. */
  details: Array<{ key: string; value: string }>;
  path?: string;
  body?: Record<string, any>;
  /** The app adds the leaf photo sent in this chat (uploaded) to body.photos. */
  attachPhoto?: boolean;
  route?: string;
}

export interface ChatRequestDto {
  farmerId?: string;
  sessionId?: string;
  message: string;
  languageCode?: string;
  audioUrl?: string;
  imageUrl?: string;
  /** Leaf photo sent with the message (base64 JPEG/PNG); goes straight to the disease model. */
  imageBase64?: string;
  channel?: 'APP' | 'WEB';
  /** The farmer spoke this message (speech recognition wrote it down) or typed it. */
  inputMode?: 'voice' | 'text';
  /** A guest's conversation state, as the last reply gave it. Checked before use; ignored for logged-in farmers. */
  state?: unknown;
}

export interface ChatResponseDto {
  sessionId: string;
  messageId: string;
  reply: string;
  languageCode: string;
  detectedIntent: string;
  uiCards: UICard[];
  toolCallsExecuted: string[];
  /** Requests ready for the farmer to confirm, and app sections to open. */
  actions: ServiceAction[];
  audioUrl?: string;
  /** What the conversation is about so far (crop, stage, request details). A guest's app sends it back next turn. */
  state?: Record<string, unknown>;
}
