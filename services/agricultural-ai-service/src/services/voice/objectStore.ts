import { createHash } from 'node:crypto';

/**
 * The few object-storage calls the voice library and farmer voice audio need: read, write
 * (optionally only if unchanged since read), list by prefix, delete. S3 in production; memory
 * for local development and tests.
 */

export interface StoredObject {
  body: Buffer;
  /** Changes whenever the object is written; used for safe read-modify-write. */
  etag?: string;
  meta: Record<string, string>;
}

export interface PutOptions {
  contentType?: string;
  cacheControl?: string;
  meta?: Record<string, string>;
  /** Write only if the object still has this etag. */
  ifMatch?: string;
  /** Write only if the object does not exist yet. */
  ifNoneMatch?: boolean;
}

/** Someone else wrote the object since it was read: read again and retry. */
export class PreconditionFailed extends Error {
  constructor() {
    super('The object changed since it was read');
    this.name = 'PreconditionFailed';
  }
}

export interface ObjectStore {
  readonly name: string;
  get(key: string): Promise<StoredObject | null>;
  put(key: string, body: Buffer, options?: PutOptions): Promise<void>;
  list(prefix: string): Promise<string[]>;
  delete(keys: string[]): Promise<void>;
}

export const sha256Hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

/** In memory: local development without a bucket, and tests. */
export class MemoryObjectStore implements ObjectStore {
  readonly name = 'memory';
  readonly objects = new Map<string, StoredObject & { contentType?: string; cacheControl?: string }>();

  async get(key: string): Promise<StoredObject | null> {
    const found = this.objects.get(key);
    return found ? { body: found.body, etag: found.etag, meta: { ...found.meta } } : null;
  }

  async put(key: string, body: Buffer, options: PutOptions = {}): Promise<void> {
    const current = this.objects.get(key);
    if (options.ifNoneMatch && current) throw new PreconditionFailed();
    if (options.ifMatch !== undefined && current?.etag !== options.ifMatch) throw new PreconditionFailed();
    this.objects.set(key, {
      body,
      etag: `"${sha256Hex(Buffer.concat([body, Buffer.from(String(Date.now() + Math.random()))])).slice(0, 32)}"`,
      meta: { ...(options.meta ?? {}) },
      contentType: options.contentType,
      cacheControl: options.cacheControl,
    });
  }

  async list(prefix: string): Promise<string[]> {
    return [...this.objects.keys()].filter((key) => key.startsWith(prefix)).sort();
  }

  async delete(keys: string[]): Promise<void> {
    for (const key of keys) this.objects.delete(key);
  }
}

type S3Like = { send(command: any): Promise<any> };

/** The private voice bucket (VOICE_BUCKET). */
export class S3ObjectStore implements ObjectStore {
  readonly name = 's3';

  constructor(private readonly bucket: string, private client?: S3Like) {}

  private async s3(): Promise<S3Like> {
    if (!this.client) {
      // Loaded on first use, so other requests do not pay for it at cold start.
      const { S3Client } = await import('@aws-sdk/client-s3');
      this.client = new S3Client({});
    }
    return this.client;
  }

  async get(key: string): Promise<StoredObject | null> {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    try {
      const out = await (await this.s3()).send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return { body: Buffer.from(await out.Body.transformToByteArray()), etag: out.ETag, meta: out.Metadata ?? {} };
    } catch (err: any) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async put(key: string, body: Buffer, options: PutOptions = {}): Promise<void> {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    try {
      await (await this.s3()).send(new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType,
        CacheControl: options.cacheControl,
        Metadata: options.meta,
        ...(options.ifMatch ? { IfMatch: options.ifMatch } : {}),
        ...(options.ifNoneMatch ? { IfNoneMatch: '*' } : {}),
      }));
    } catch (err: any) {
      const status = err?.$metadata?.httpStatusCode;
      if (err?.name === 'PreconditionFailed' || status === 412 || status === 409) throw new PreconditionFailed();
      throw err;
    }
  }

  async list(prefix: string): Promise<string[]> {
    const { ListObjectsV2Command } = await import('@aws-sdk/client-s3');
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const out = await (await this.s3()).send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      for (const item of out.Contents ?? []) if (item.Key) keys.push(item.Key);
      token = out.IsTruncated ? out.NextContinuationToken : undefined;
    } while (token);
    return keys;
  }

  async delete(keys: string[]): Promise<void> {
    if (!keys.length) return;
    const { DeleteObjectsCommand } = await import('@aws-sdk/client-s3');
    for (let i = 0; i < keys.length; i += 1000) {
      await (await this.s3()).send(new DeleteObjectsCommand({
        Bucket: this.bucket,
        Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
      }));
    }
  }
}
