import crypto from 'crypto';
import http from 'http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';

async function runNotificationTests() {
  console.log('🧪 Starting Independent Notification Service Test Suite...\n');

  const app = createApp();
  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) {
      console.log(`✅ PASS: ${name}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${name}`, detail || '');
      failed++;
    }
  };

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/health`);
    const healthJson: any = await healthRes.json();
    assert(healthRes.status === 200, 'GET /health returns 200 OK');
    assert(
      healthJson.service === 'kissan-mithar-notification-service',
      'Identifies kissan-mithar-notification-service'
    );
    assert(Boolean(healthRes.headers.get('x-request-id')), 'Echoes x-request-id header');

    // 2. Auth protection on farmer inbox
    const unauthRes = await fetch(`${baseUrl}/api/notifications`);
    assert(unauthRes.status === 401, 'GET /api/notifications without auth returns 401');

    // 3. RBAC enforcement on admin-stats for non-admin token
    const farmerToken = jwt.sign({ userId: 'farmer-1', role: 'FARMER' }, env.JWT_SECRET, {
      expiresIn: '1h',
    });
    const rbacRes = await fetch(`${baseUrl}/api/notifications/admin-stats`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
    });
    assert(rbacRes.status === 403, 'GET /api/notifications/admin-stats rejects FARMER with 403');

    // 4. RBAC: broadcasting requires marketing.publish — a System Admin cannot publish
    const sysAdminToken = jwt.sign({ userId: 'admin-0', role: 'ADMIN', staffRole: 'SYSTEM_ADMIN' }, env.JWT_SECRET, {
      expiresIn: '1h',
    });
    const sysAdminBroadcast = await fetch(`${baseUrl}/api/notifications/admin-broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sysAdminToken}` },
      body: JSON.stringify({ targetType: 'ALL', title: 'A', body: 'hi' }),
    });
    assert(sysAdminBroadcast.status === 403, 'POST /api/notifications/admin-broadcast rejects SYSTEM_ADMIN (no marketing.publish) with 403');

    // 4b. Broadcast schema validation for a Marketing & Communications token
    const adminToken = jwt.sign({ userId: 'admin-1', role: 'ADMIN', staffRole: 'MARKETING_MANAGER' }, env.JWT_SECRET, {
      expiresIn: '1h',
    });
    const invalidBroadcast = await fetch(`${baseUrl}/api/notifications/admin-broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ targetType: 'ALL', title: 'A', body: 'hi' }),
    });
    assert(
      invalidBroadcast.status === 400,
      'POST /api/notifications/admin-broadcast rejects malformed payload with 400'
    );

    // 5. Internal endpoint rejects unsigned calls
    const unsignedInternal = await fetch(`${baseUrl}/internal/notifications/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ farmerId: 'f1', title: 'Test', body: 'Hello' }),
    });
    assert(
      unsignedInternal.status === 403,
      'POST /internal/notifications/send rejects unsigned internal calls with 403'
    );

    // 6. Internal endpoint validates payload after passing HMAC signature verification
    const ts = String(Date.now());
    const sigPayload = `field-service:${ts}:POST:/internal/notifications/send`;
    const sig = crypto
      .createHmac('sha256', env.INTERNAL_SERVICE_SECRET)
      .update(sigPayload)
      .digest('hex');

    const signedBadPayload = await fetch(`${baseUrl}/internal/notifications/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-name': 'field-service',
        'x-service-timestamp': ts,
        'x-service-signature': sig,
      },
      body: JSON.stringify({ farmerId: '' }),
    });
    assert(
      signedBadPayload.status === 400,
      'POST /internal/notifications/send accepts valid HMAC signature and validates DTO (400)'
    );

    // Broadcast queue (SQS batches delivered to POST /events by the Lambda Web Adapter)
    const { toBatches, FCM_BATCH_SIZE } = await import('../src/queue/broadcastQueue.js');
    const tokens = Array.from({ length: 1201 }, (_, i) => `tok-${i}`);
    const batches = toBatches({ broadcastId: 'b-1', title: 't', body: 'b', type: 'INFO', deepLink: '' }, tokens);
    assert(
      batches.length === 3 && batches[0].tokens.length === FCM_BATCH_SIZE && batches[2].tokens.length === 201 && batches.every((b) => b.totalBatches === 3),
      'Broadcast tokens split into FCM-sized batches (500, 500, 201)'
    );

    const signedBody = (payload: string) =>
      JSON.stringify({ payload, signature: crypto.createHmac('sha256', env.INTERNAL_SERVICE_SECRET).update(payload).digest('hex') });
    const sqsEvent = (records: Array<{ messageId: string; body: string }>) =>
      fetch(`${baseUrl}/events`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ Records: records }) }).then(
        async (r) => ({ status: r.status, json: (await r.json()) as any })
      );

    const forged = await sqsEvent([{ messageId: 'm-forged', body: JSON.stringify({ payload: JSON.stringify(batches[0]), signature: 'not-a-signature' }) }]);
    assert(forged.status === 200 && forged.json.batchItemFailures.length === 0, 'Forged queue message is dropped (not sent, not retried)');

    const valid = await sqsEvent([{ messageId: 'm-valid', body: signedBody(JSON.stringify(batches[2])) }]);
    assert(valid.status === 200 && valid.json.batchItemFailures.length === 0, 'Signed queue message is processed');

    const broken = await sqsEvent([
      { messageId: 'm-ok', body: signedBody(JSON.stringify(batches[1])) },
      { messageId: 'm-broken', body: '{not json' },
    ]);
    assert(
      broken.status === 200 && broken.json.batchItemFailures.length === 1 && broken.json.batchItemFailures[0].itemIdentifier === 'm-broken',
      'Only the failed message in a batch is reported back to SQS for retry'
    );
  } finally {
    server.close();
  }

  console.log(`\n📊 NOTIFICATION SERVICE TESTS: ${passed} PASSED, ${failed} FAILED`);
  if (failed > 0) process.exit(1);
}

runNotificationTests();
