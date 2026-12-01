import crypto from 'crypto';
import { SQSClient, SendMessageBatchCommand } from '@aws-sdk/client-sqs';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getFirebaseMessaging } from '../config/firebase.js';

/*
 * Push-notification fan-out for admin broadcasts, via Amazon SQS.
 *
 * Sending to every device inside the HTTP request does not scale: a Lambda
 * request stops at 29 seconds. Instead the request stores the in-app
 * notifications, splits the device tokens into batches of 500 (the FCM
 * multicast limit) and puts each batch on BROADCAST_QUEUE_URL. SQS then invokes
 * this same function with those batches (the Lambda Web Adapter delivers them
 * as POST /events); each batch is sent independently and retried on failure,
 * and after three failed attempts it moves to the dead-letter queue.
 *
 * Without BROADCAST_QUEUE_URL (local development) batches are sent in-process.
 */

export const FCM_BATCH_SIZE = 500;

export interface BroadcastBatch {
  broadcastId: string;
  batch: number;
  totalBatches: number;
  title: string;
  body: string;
  type: string;
  deepLink: string;
  tokens: string[];
}

const queueUrl = () => process.env.BROADCAST_QUEUE_URL?.trim() || '';
export const broadcastQueueEnabled = () => queueUrl() !== '';

let sqs: SQSClient | null = null;
const client = () => (sqs ??= new SQSClient({}));

/** Messages are signed so only this platform can put work on the queue path. */
const sign = (payload: string) => crypto.createHmac('sha256', env.INTERNAL_SERVICE_SECRET).update(payload).digest('hex');

function verify(payload: string, signature: unknown): boolean {
  if (typeof signature !== 'string') return false;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export function toBatches(base: Omit<BroadcastBatch, 'batch' | 'totalBatches' | 'tokens'>, tokens: string[]): BroadcastBatch[] {
  const totalBatches = Math.ceil(tokens.length / FCM_BATCH_SIZE);
  return Array.from({ length: totalBatches }, (_, i) => ({
    ...base,
    batch: i + 1,
    totalBatches,
    tokens: tokens.slice(i * FCM_BATCH_SIZE, (i + 1) * FCM_BATCH_SIZE),
  }));
}

/** Put batches on SQS (10 messages per API call). Returns how many were queued. */
export async function enqueueBroadcastBatches(batches: BroadcastBatch[]): Promise<number> {
  let queued = 0;
  for (let i = 0; i < batches.length; i += 10) {
    const entries = batches.slice(i, i + 10).map((b) => {
      const payload = JSON.stringify(b);
      return { Id: `b${b.batch}`, MessageBody: JSON.stringify({ payload, signature: sign(payload) }) };
    });
    const res = await client().send(new SendMessageBatchCommand({ QueueUrl: queueUrl(), Entries: entries }));
    if (res.Failed?.length) {
      throw new Error(`SQS rejected ${res.Failed.length} broadcast batch(es): ${res.Failed.map((f) => f.Message).join('; ')}`);
    }
    queued += entries.length;
  }
  return queued;
}

/** Send one batch through FCM. Throws on transport errors so SQS retries it. */
export async function sendBroadcastBatch(b: BroadcastBatch): Promise<{ success: number; failure: number }> {
  const messaging = getFirebaseMessaging();
  if (!messaging || b.tokens.length === 0) return { success: 0, failure: 0 };
  const res = await messaging.sendEachForMulticast({
    tokens: b.tokens,
    notification: { title: b.title, body: b.body },
    data: { type: b.type, deepLink: b.deepLink, broadcast: 'true', broadcastId: b.broadcastId },
  });
  return { success: res.successCount, failure: res.failureCount };
}

interface SqsEvent {
  Records?: Array<{ messageId: string; body: string; eventSource?: string }>;
}

/**
 * SQS batch handler (POST /events). Returns the partial-batch response so only
 * failed messages are retried. Messages that fail signature or shape checks are
 * dropped, not retried.
 */
export async function handleBroadcastEvent(event: SqsEvent): Promise<{ batchItemFailures: Array<{ itemIdentifier: string }> }> {
  const failures: Array<{ itemIdentifier: string }> = [];
  for (const record of event.Records ?? []) {
    try {
      const { payload, signature } = JSON.parse(record.body);
      if (typeof payload !== 'string' || !verify(payload, signature)) {
        logger.warn({ messageId: record.messageId }, 'Dropped broadcast message with an invalid signature');
        continue;
      }
      const batch = JSON.parse(payload) as BroadcastBatch;
      const result = await sendBroadcastBatch(batch);
      logger.info({ broadcastId: batch.broadcastId, batch: `${batch.batch}/${batch.totalBatches}`, ...result }, 'Broadcast batch sent');
    } catch (err: any) {
      logger.warn({ messageId: record.messageId, err: err?.message }, 'Broadcast batch failed; SQS will retry');
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
}
