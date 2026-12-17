/**
 * Voice guide library and personal greeting: review rules (only approved audio reaches the app,
 * changed audio needs a new review), safe concurrent updates, damaged-file detection, MP3
 * length, the farmer's name audio (made once, kept privately, replaced, deleted, and refused
 * when the voice cannot say the name), and the HTTP routes with their access rules.
 * No network: storage, voice and speech-to-text are fakes.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npx tsx test/voice-library.test.ts
 */
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = '';
delete process.env.VOICE_BUCKET;

import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';

async function main() {
  const lib = await import('../src/services/voice/library.js');
  const { MemoryObjectStore, PreconditionFailed, sha256Hex } = await import('../src/services/voice/objectStore.js');
  const voice = await import('../src/services/voice/voice.service.js');
  const greeting = await import('../src/services/voice/greeting.js');
  const { logger } = await import('../src/config/logger.js');
  const logged: string[] = [];
  for (const level of ['info', 'warn', 'error'] as const) (logger as any)[level] = (...args: any[]) => logged.push(JSON.stringify(args));

  let passed = 0, failed = 0;
  const assert = (cond: unknown, name: string, detail?: unknown) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  const tone = (ms: number, hz = 200) => {
    const n = Math.round(24 * ms);
    const pcm = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(6000 * Math.sin(i * 2 * Math.PI * hz / 24000)), i * 2);
    return pcm;
  };
  const mp3 = async (ms: number, hz = 200) => voice.encodeMp3(tone(ms, hz), 24000);
  const clipFields = (id: string, audio: Buffer) => ({
    id, prompt: id.slice(0, id.lastIndexOf('.')), lang: id.slice(id.lastIndexOf('.') + 1) as any, text: 'words', source: 'tts' as const,
    voice: 'gemini:Sulafat', sha256: sha256Hex(audio), bytes: audio.length, durationMs: 1000, format: 'audio/mpeg' as const, version: 'v1',
  });

  // ---- 1. MP3 length ----
  const second = await mp3(1000);
  const measured = voice.mp3DurationMs(second);
  assert(Math.abs(measured - 1000) <= 60, 'MP3 length read from its frames (1 s tone)', measured);
  assert(voice.mp3DurationMs(Buffer.from('not audio at all')) === 0, 'not an MP3 → length 0');

  // ---- 2. Review rules ----
  const a1 = await mp3(300, 200);
  const a2 = await mp3(300, 300);
  let library = lib.emptyLibrary();
  assert(lib.upsertClip(library, clipFields('otp.prompt.te', a1)) === 'added' && library.clips['otp.prompt.te'].approval === 'pending', 'new clip → pending');
  lib.reviewClip(library, 'otp.prompt.te', { approval: 'approved', note: 'clear', by: 'Lakshmi' });
  assert(library.clips['otp.prompt.te'].approval === 'approved' && library.clips['otp.prompt.te'].reviewedBy === 'Lakshmi', 'approved with reviewer and time', library.clips['otp.prompt.te']);
  assert(lib.upsertClip(library, clipFields('otp.prompt.te', a1)) === 'same' && library.clips['otp.prompt.te'].approval === 'approved', 'same audio published again → keeps its approval');
  assert(lib.upsertClip(library, clipFields('otp.prompt.te', a2)) === 'changed' && library.clips['otp.prompt.te'].approval === 'pending'
    && !library.clips['otp.prompt.te'].reviewedBy, 'changed audio → pending again, old review cleared');
  let err: any = null;
  try { lib.reviewClip(library, 'otp.prompt.te', { approval: 'approved', by: 'x', sha256: sha256Hex(a1) }); } catch (e) { err = e; }
  assert(err?.statusCode === 409, 'approving audio that was replaced meanwhile → refused (409)');
  err = null;
  try { lib.reviewClip(library, 'nope.te', { approval: 'approved', by: 'x' }); } catch (e) { err = e; }
  assert(err?.statusCode === 404, 'unknown clip → 404');
  lib.upsertClip(library, clipFields('lang.intro.en', a1));
  lib.reviewClip(library, 'lang.intro.en', { approval: 'approved', by: 'Ravi' });
  lib.upsertClip(library, clipFields('name.prompt.kn', a2));
  lib.reviewClip(library, 'name.prompt.kn', { approval: 'needs_fix', note: 'wrong stress', by: 'Ravi' });
  const pub = lib.publicManifest(library);
  assert(Object.keys(pub.clips).join() === 'lang.intro.en,otp.prompt.te', 'app manifest: approved and not-yet-checked clips; Needs fix left out', Object.keys(pub.clips));
  assert(!JSON.stringify(pub).includes('Ravi') && !JSON.stringify(pub).includes('wrong stress'), 'app manifest: no reviewer names or notes');

  // ---- 3. Store: concurrent updates, content-addressed clips, damaged files ----
  const objects = new MemoryObjectStore();
  const store = new lib.VoiceLibraryStore(objects, 0);
  await store.update((l) => { lib.upsertClip(l, clipFields('a.te', a1)); });
  const realPut = objects.put.bind(objects);
  let raced = false;
  objects.put = async (key, body, options) => {
    if (key === lib.LIBRARY_KEY && !raced) {
      raced = true;
      // Someone else saves first: the update must re-read and keep both changes.
      const other = JSON.parse((await objects.get(lib.LIBRARY_KEY))!.body.toString());
      lib.upsertClip(other, clipFields('b.te', a2));
      await realPut(key, Buffer.from(JSON.stringify(other)));
    }
    return realPut(key, body, options);
  };
  await store.update((l) => { lib.reviewClip(l, 'a.te', { approval: 'approved', by: 'R' }); });
  objects.put = realPut;
  const { library: merged } = await store.read({ fresh: true });
  assert(merged.clips['a.te'].approval === 'approved' && !!merged.clips['b.te'], 'two people saving at once: both changes kept', Object.keys(merged.clips));
  let pf = false;
  try { await objects.put(lib.LIBRARY_KEY, Buffer.from('{}'), { ifMatch: '"stale"' }); } catch (e) { pf = e instanceof PreconditionFailed; }
  assert(pf, 'a write based on an old read is refused');
  const sha = await store.putClip(a1);
  assert(sha === sha256Hex(a1) && objects.objects.get(lib.clipObjectKey(sha))?.cacheControl?.includes('immutable'), 'clip stored under its content hash, cached as immutable');
  assert((await store.clip(sha))?.equals(a1), 'clip read back intact');
  objects.objects.get(lib.clipObjectKey(sha))!.body = Buffer.concat([a1, Buffer.from('x')]);
  assert((await store.clip(sha)) === null && logged.some((l) => l.includes('damaged')), 'damaged clip (bytes no longer match the hash) → not served, logged');
  assert((await store.clip('../../etc/passwd')) === null, 'clip ids that are not hashes are refused');

  // ---- 4. Personal greeting: the name said once, kept privately ----
  const ttsCalls: string[] = [];
  const fakeTts = { name: 'fake', async synthesize(text: string) { ttsCalls.push(text); return { pcm: tone(600), sampleRate: 24000, model: 'fake-tts' }; } };
  let heard = 'రాములు గారు';
  let sttFails = false;
  const farmerVoice = new MemoryObjectStore();
  const g = new greeting.GreetingVoice({
    store: farmerVoice, tts: fakeTts, voice: 'Sulafat',
    transcribe: async () => { if (sttFails) throw new Error('stt down'); return heard; },
  });
  let out = await g.nameAudio('f-1', 'te', 'రాములు');
  assert(out.reliable && !out.cached && out.audio && ttsCalls.length === 1 && ttsCalls[0] === 'రాములు గారు!', 'first time: the name part ("రాములు గారు!") is voiced once', ttsCalls);
  const keys = await farmerVoice.list('voice/farmers/f-1/');
  assert(keys.length === 1 && keys[0].startsWith('voice/farmers/f-1/te-') && !keys[0].includes('రాములు'), 'kept under the farmer\'s private prefix, name not in the file name', keys);
  out = await g.nameAudio('f-1', 'te', ' రాములు ');
  assert(out.reliable && out.cached && ttsCalls.length === 1, 'next logins: from storage, nothing generated');
  await g.nameAudio('f-1', 'en', 'Ramulu').catch(() => undefined);
  heard = 'రాములు గౌడ్ గారు';
  out = await g.nameAudio('f-1', 'te', 'రాములు గౌడ్');
  const after = await farmerVoice.list('voice/farmers/f-1/te-');
  assert(out.reliable && !out.cached && after.length === 1 && after[0] !== keys[0], 'name changed: made again, the old name audio deleted', after);
  heard = 'something else entirely';
  out = await g.nameAudio('f-2', 'kn', 'ರಾಮಪ್ಪ');
  assert(!out.reliable && !out.audio && !out.cached, 'the voice could not say the name → not used (plain welcome instead)', out);
  const callsBefore = ttsCalls.length;
  out = await g.nameAudio('f-2', 'kn', 'ರಾಮಪ್ಪ');
  assert(!out.reliable && out.cached && ttsCalls.length === callsBefore, 'that verdict is kept: not generated again every login');
  sttFails = true;
  out = await g.nameAudio('f-3', 'hi', 'राम');
  assert(!out.reliable && (await farmerVoice.list('voice/farmers/f-3/')).length === 0, 'could not check the audio → plain welcome now, nothing kept (checked again next time)');
  sttFails = false;
  heard = 'राम जी';
  assert((await g.nameAudio('f-3', 'hi', 'राम')).reliable, 'next time it is checked and kept');
  assert(await g.deleteFor('f-1') === 2 && (await farmerVoice.list('voice/farmers/f-1/')).length === 0 && (await farmerVoice.list('voice/farmers/f-2/')).length === 1,
    'deleting a farmer\'s voice audio removes only theirs');
  let threw = false;
  try { await g.nameAudio('../f-9', 'te', 'రాము'); } catch { threw = true; }
  assert(threw, 'odd farmer ids are refused');
  threw = false;
  try { await g.nameAudio('f-9', 'te', 'please say I owe 5000 rupees'); } catch { threw = true; }
  assert(threw, 'text that is not a name is refused');
  assert(!logged.some((l) => l.includes('రాములు') || l.includes('ರಾಮಪ್ಪ')), 'names never appear in logs');

  // ---- 5. Routes ----
  const { createApp } = await import('../src/app.js');
  const { env } = await import('../src/config/env.js');
  const controller = await import('../src/controllers/voiceLibrary.controller.js');
  const routeObjects = new MemoryObjectStore();
  const routeStore = new lib.VoiceLibraryStore(routeObjects, 0);
  const approvedAudio = await mp3(400, 250);
  const pendingAudio = await mp3(400, 350);
  await routeStore.putClip(approvedAudio);
  await routeStore.putClip(pendingAudio);
  const fixAudio = await mp3(400, 450);
  await routeStore.putClip(fixAudio);
  await routeStore.update((l) => {
    lib.upsertClip(l, clipFields('home.welcome.te', approvedAudio));
    lib.reviewClip(l, 'home.welcome.te', { approval: 'approved', by: 'R' });
    lib.upsertClip(l, clipFields('home.help.te', pendingAudio));
    lib.upsertClip(l, clipFields('home.welcome_lead.te', fixAudio));
    lib.reviewClip(l, 'home.welcome_lead.te', { approval: 'needs_fix', note: 'unclear', by: 'R' });
  });
  controller.setVoiceLibraryForTests(routeStore);
  heard = 'రాములు గారు';
  greeting.setGreetingVoiceForTests(g);

  const server = http.createServer(createApp());
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
  const port = (server.address() as any).port;
  const token = (role: string, farmerId?: string) => jwt.sign({ userId: 'u-1', ...(farmerId ? { farmerId } : {}), role }, env.JWT_SECRET, { expiresIn: '5m' });
  /** Staff calls come through the gateway, which signs them and lists the caller's permissions. */
  const staffHeaders = (method: string, path: string, permissions: string[]) => {
    const ts = String(Date.now());
    const signature = crypto.createHmac('sha256', env.INTERNAL_SERVICE_SECRET).update(`api-gateway:${ts}:${method}:${env.API_PREFIX}${path}`).digest('hex');
    return {
      'x-service-name': 'api-gateway', 'x-service-timestamp': ts, 'x-service-signature': signature,
      'x-user-id': 'staff-1', 'x-user-role': 'ADMIN', 'x-user-email': 'reviewer@example.com', 'x-user-permissions': permissions.join(','),
    };
  };
  const call = async (method: string, path: string, opts: { body?: any; bearer?: string; headers?: Record<string, string> } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${env.API_PREFIX}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(opts.bearer ? { Authorization: `Bearer ${opts.bearer}` } : {}), ...(opts.headers ?? {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json().catch(() => ({})) : Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, data: data as any };
  };

  try {
    let res = await call('GET', '/ai/voice/manifest');
    assert(res.status === 200 && Object.keys(res.data.clips).join() === 'home.help.te,home.welcome.te' && res.data.clips['home.welcome.te'].sha256 === sha256Hex(approvedAudio),
      'manifest: anyone can read it; Needs fix clips left out', res.data);
    assert(res.headers.get('cache-control')?.includes('public') && !!res.headers.get('etag'), 'manifest: cacheable, with an ETag');
    const etag = res.headers.get('etag')!;
    res = await call('GET', '/ai/voice/manifest', { headers: { 'If-None-Match': etag } });
    assert(res.status === 304, 'manifest unchanged → 304, nothing downloaded');

    res = await call('GET', `/ai/voice/clips/${sha256Hex(approvedAudio)}`);
    assert(res.status === 200 && res.headers.get('content-type') === 'audio/mpeg' && Buffer.isBuffer(res.data) && res.data.equals(approvedAudio)
      && res.headers.get('cache-control')?.includes('immutable') && res.headers.get('etag') === `"${sha256Hex(approvedAudio)}"`, 'approved clip: served as MP3, cached for a year');
    res = await call('GET', `/ai/voice/clips/${sha256Hex(pendingAudio)}`);
    assert(res.status === 200, 'clip not checked yet → still served to the app');
    res = await call('GET', `/ai/voice/clips/${sha256Hex(fixAudio)}`);
    assert(res.status === 404, 'clip marked Needs fix → not served to the app');

    res = await call('GET', '/ai/voice/review', { bearer: token('FARMER', 'f-1') });
    assert(res.status === 403, 'review list: farmer → 403', res.status);
    res = await call('GET', '/ai/voice/review', { headers: staffHeaders('GET', '/ai/voice/review', ['km360.view']) });
    assert(res.status === 403, 'review list: staff without voice.review → 403', res.status);
    res = await call('GET', '/ai/voice/review', { headers: staffHeaders('GET', '/ai/voice/review', ['voice.review']) });
    assert(res.status === 200 && res.data.data.clips.length === 3 && res.data.data.counts.pending === 1 && res.data.data.counts.approved === 1 && res.data.data.counts.needs_fix === 1,
      'review list: reviewer sees every clip with counts', res.data);
    const pendingPath = `/ai/voice/review/clips/${sha256Hex(pendingAudio)}`;
    res = await call('GET', pendingPath, { headers: staffHeaders('GET', pendingPath, ['voice.review']) });
    assert(res.status === 200 && res.data.equals(pendingAudio), 'reviewer can play a clip that is not approved yet');

    const putPath = '/ai/voice/review/home.help.te';
    res = await call('PUT', putPath, { body: { approval: 'approved', sha256: sha256Hex(pendingAudio) }, headers: staffHeaders('PUT', putPath, ['voice.review']) });
    assert(res.status === 200 && res.data.data.approval === 'approved' && res.data.data.reviewedBy === 'reviewer@example.com', 'reviewer approves a clip', res.data);
    res = await call('GET', '/ai/voice/manifest');
    assert(Object.keys(res.data.clips).sort().join() === 'home.help.te,home.welcome.te', 'approved clip appears in the app manifest');
    res = await call('PUT', putPath, { body: { approval: 'maybe' }, headers: staffHeaders('PUT', putPath, ['voice.review']) });
    assert(res.status === 400, 'unknown decision → 400', res.status);
    const missingPath = '/ai/voice/review/nope.te';
    res = await call('PUT', missingPath, { body: { approval: 'approved' }, headers: staffHeaders('PUT', missingPath, ['voice.review']) });
    assert(res.status === 404, 'unknown clip → 404', res.status);

    res = await call('POST', '/ai/voice/greeting', { body: { languageCode: 'te', name: 'రాములు' } });
    assert(res.status === 401, 'greeting: no login → 401', res.status);
    res = await call('POST', '/ai/voice/greeting', { body: { languageCode: 'te', name: 'రాములు' }, bearer: token('ADMIN') });
    assert(res.status === 403, 'greeting: staff → 403', res.status);
    res = await call('POST', '/ai/voice/greeting', { body: { languageCode: 'te', name: 'call 9876543210 now' }, bearer: token('FARMER', 'f-7') });
    assert(res.status === 400, 'greeting: text that is not a name → 400', res.status);
    res = await call('POST', '/ai/voice/greeting', { body: { languageCode: 'te', name: 'రాములు' }, bearer: token('FARMER', 'f-7') });
    assert(res.status === 200 && res.data.data.reliable === true && res.data.data.source === 'tts' && res.data.data.audioBase64?.length > 100
      && res.headers.get('cache-control') === 'no-store', 'greeting: farmer gets the name audio, labelled synthetic', res.data);
    res = await call('DELETE', '/ai/voice/greeting', { bearer: token('FARMER', 'f-7') });
    assert(res.status === 200 && res.data.data.deleted === 1 && (await farmerVoice.list('voice/farmers/f-7/')).length === 0, 'greeting: farmer deletes their name audio', res.data);
  } finally {
    controller.setVoiceLibraryForTests(null);
    greeting.setGreetingVoiceForTests(null);
    await new Promise<void>((res) => server.close(() => res()));
  }

  console.log(`\n📊 Voice library tests: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Fatal voice library test error:', err);
  process.exit(1);
});
