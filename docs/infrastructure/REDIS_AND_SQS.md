# Redis and SQS

Production runs every service on AWS Lambda. Each request may land on a different, short-lived copy of a service, so anything held in process memory is per copy and is lost on a cold start. Two managed pieces fill that gap.

## Redis (Upstash)

Redis is **optional**. With `REDIS_URL` empty, or while Redis is unreachable, every caller falls back to in-process behaviour. Commands are skipped as soon as the connection is not ready, so an outage adds no delay. The shared client is `src/config/redis.ts`, with an identical copy in each service that uses it.

| Use | Where | Key prefix | TTL |
|---|---|---|---|
| GET response cache, per user and per PRODUCTION / DEMO view | `middleware/cache.ts` (gateway, identity, field, analytics, AI) | `km:resp:<service>:` | per route (15–300 s) |
| Weather forecast | AI `weather.service.ts` | `km:weather:` | 10 min live, 60 s simulated |
| Gateway request budget (staff 3000, farmers 1200, anonymous 600 per 15 min) | gateway `middleware/rateLimiter.ts` | `km:rl:gw:` | window |
| OTP send: 5 per phone or e-mail, 20 per IP. OTP verify: 10 per phone or e-mail. Logins: 60 per IP | identity `middleware/rateLimiter.ts` | `km:rl:identity:` | 10 min |

The gateway forwards the caller's IP as `x-client-ip`. Identity trusts that header only on HMAC-signed gateway requests. Before this change, every OTP and login attempt was counted against the gateway's own IP.

**Production setup:**

1. Create an Upstash Redis database in ap-southeast-2 (Sydney).
2. Copy its `rediss://` URL.
3. Add the URL as the GitHub Actions secret `REDIS_URL`.
4. Run the workflow with `deploy_mode = full-sam`. The pipeline passes the secret to the `RedisUrl` template parameter, which sets `REDIS_URL` on every function.

**Local:** `docker compose -f docker-compose.platform.yml up redis`, or `docker run -p 6379:6379 redis:7.4-alpine`. Then set `REDIS_URL=redis://127.0.0.1:6379`.

## SQS: broadcast push fan-out

Admin broadcasts used to send push notifications in a loop inside the HTTP request, and Lambda stops a request at 29 s. The flow is now:

1. `POST /notifications/admin-broadcast` resolves the PRODUCTION target farmers, stores their in-app notifications, and splits the device tokens into batches of 500 (the FCM multicast limit).
2. Each batch is HMAC-signed and sent to `kissan-mithar-broadcast-<env>`. The API responds immediately with `delivery: "QUEUED"` and a `broadcastId`.
3. SQS invokes the notification function with up to 5 messages at a time, at most 2 copies concurrently. The Lambda Web Adapter delivers them as `POST /events`.
4. Each batch is verified and sent. Only failed messages are returned for retry. Forged messages are dropped.
5. After 3 failed attempts, a batch moves to `kissan-mithar-broadcast-dlq-<env>`, which keeps messages for 14 days.

Without `BROADCAST_QUEUE_URL` (local development), batches are sent in-process.

**Operations:**

- Queue depth: `aws sqs get-queue-attributes --queue-url <BroadcastQueueUrl> --attribute-names ApproximateNumberOfMessages`
- Failed batches: inspect the DLQ (stack output `BroadcastDeadLetterQueueUrl`), then use *Start DLQ redrive* in the SQS console once the cause is fixed.
- Logs: search the notification function's log group for "Broadcast batch sent" or "Broadcast batch failed".

## Not used

- **RabbitMQ / Amazon MQ** would do the same job as SQS, at a fixed monthly cost and with an always-on consumer.
- **BullMQ** needs a long-running worker, which Lambda cannot host.
- **nginx** already serves the web app inside its Lambda, behind CloudFront. API Gateway handles API routing.
