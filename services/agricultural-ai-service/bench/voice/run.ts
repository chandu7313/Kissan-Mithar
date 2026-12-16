/**
 * KM 360 Telugu voice benchmark. For each sentence in cases.json:
 *   1. its audio: a real recording from --audio-dir (<id>.wav, .m4a, .mp3, .ogg or .webm), or
 *      KM 360's own voice saying it (synthetic: a weaker test of recognition);
 *   2. field noise, for the noisy cases;
 *   3. speech-to-text through the same code the server uses, scored against the sentence;
 *   4. KM 360's answer to what was heard (unless --no-chat), checked for language, length and,
 *      for unclear questions, that it asks back instead of stating an amount.
 * Writes report.md, results.json, results.csv, the clips, and ratings.csv for listeners.
 *
 * It calls Gemini (paid): about 100 voice, 100 transcription and 100 chat requests for the full set.
 *
 *   GEMINI_API_KEY=... DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run bench:voice -- [options]
 *   --limit N            first N cases only
 *   --only a,b           categories: conversational, vocabulary, mixed, noisy, ambiguous
 *   --no-chat            speech-to-text only
 *   --audio-dir DIR      real recordings, named by case id (noisy cases use their sameSpeechAs id)
 *   --out DIR            where to write (default bench/voice/results/<time>)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addNoise, NoiseType, Pcm, readWav, snrOf, writeWav } from './audio.js';
import { asksBack, cer, entityFound, mean, median, normalize, percentile, scriptLanguage, statesDose, wer } from './score.js';

interface Case {
  id: string;
  category: 'conversational' | 'vocabulary' | 'mixed' | 'noisy' | 'ambiguous';
  text: string;
  entities: string[];
  noise?: { type: NoiseType; snrDb: number };
  sameSpeechAs?: string;
  expect?: 'ask_back';
}

interface Result {
  id: string;
  category: Case['category'];
  reference: string;
  audio: 'recorded' | 'synthetic';
  ttsMs?: number;
  snrDb?: number;
  heard?: string;
  heardLanguage?: string;
  sttProvider?: string;
  sttMs?: number;
  wer?: number;
  cer?: number;
  entities: number;
  entitiesFound: number;
  missed: string[];
  unclearMarked?: boolean;
  reply?: string;
  replyLanguage?: string;
  replyWords?: number;
  chatMs?: number;
  asksBack?: boolean;
  statesDose?: boolean;
  error?: string;
}

const here = dirname(fileURLToPath(import.meta.url));
const MIME: Record<string, string> = { wav: 'audio/wav', m4a: 'audio/m4a', mp3: 'audio/mpeg', ogg: 'audio/ogg', webm: 'audio/webm' };

function args() {
  const a = process.argv.slice(2);
  const get = (name: string) => {
    const i = a.indexOf(name);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return {
    limit: get('--limit') ? Number(get('--limit')) : undefined,
    only: get('--only')?.split(',').map((s) => s.trim()),
    chat: !a.includes('--no-chat'),
    audioDir: get('--audio-dir'),
    out: get('--out') || join(here, 'results', new Date().toISOString().replace(/[:.]/g, '-')),
  };
}

const fmt = (v: number | undefined, digits = 0) => (v === undefined ? '—' : v.toFixed(digits));
const pct = (v: number | undefined) => (v === undefined ? '—' : `${Math.round(v * 100)}%`);

async function main() {
  const opt = args();
  if (!process.env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY (the benchmark calls Gemini).');
  const { SpeechService } = await import('../../src/services/ai/speech.service.js');
  const { OrchestratorService } = await import('../../src/services/ai/orchestrator.service.js');
  const { logger } = await import('../../src/config/logger.js');
  for (const level of ['info', 'warn', 'error', 'debug'] as const) (logger as any)[level] = () => {};

  let cases: Case[] = JSON.parse(readFileSync(join(here, 'cases.json'), 'utf8')).cases;
  if (opt.only) cases = cases.filter((c) => opt.only!.includes(c.category));
  if (opt.limit) cases = cases.slice(0, opt.limit);
  mkdirSync(join(opt.out, 'clips'), { recursive: true });
  const allCases: Case[] = JSON.parse(readFileSync(join(here, 'cases.json'), 'utf8')).cases;

  // Clean speech per sentence, made once (noisy cases reuse it).
  type Speech = { bytes: Buffer; mime: string; audio: Result['audio']; ttsMs?: number };
  const speech = new Map<string, Speech>();
  const speechFor = async (id: string): Promise<Speech> => {
    const known = speech.get(id);
    if (known) return known;
    for (const ext of Object.keys(MIME)) {
      const file = opt.audioDir && join(opt.audioDir, `${id}.${ext}`);
      if (file && existsSync(file)) {
        const got: Speech = { bytes: readFileSync(file), mime: MIME[ext], audio: 'recorded' };
        speech.set(id, got);
        return got;
      }
    }
    const text = allCases.find((c) => c.id === id)?.text;
    if (!text) throw new Error(`No sentence ${id}`);
    const started = Date.now();
    const voiced = await SpeechService.speak(text);
    const got: Speech = { bytes: Buffer.from(voiced.audioBase64, 'base64'), mime: 'audio/wav', audio: 'synthetic', ttsMs: Date.now() - started };
    writeFileSync(join(opt.out, 'clips', `${id}.wav`), got.bytes);
    speech.set(id, got);
    return got;
  };

  const results: Result[] = [];
  for (const [n, c] of cases.entries()) {
    const r: Result = { id: c.id, category: c.category, reference: c.text, audio: 'synthetic', entities: c.entities.length, entitiesFound: 0, missed: [] };
    try {
      const source = await speechFor(c.sameSpeechAs || c.id);
      r.audio = source.audio;
      if (!c.sameSpeechAs) r.ttsMs = source.ttsMs;
      let bytes = source.bytes;
      if (c.noise) {
        if (source.mime !== 'audio/wav') throw new Error('Noise can only be added to WAV recordings');
        const clean = readWav(bytes);
        const others: Pcm[] = [];
        if (c.noise.type === 'crowd') {
          for (const other of ['conv-05', 'conv-21', 'vocab-08'].filter((o) => o !== c.sameSpeechAs)) {
            const s = await speechFor(other);
            if (s.mime === 'audio/wav') others.push(readWav(s.bytes));
          }
        }
        const noisy = addNoise(clean, c.noise.type, c.noise.snrDb, n + 1, others);
        r.snrDb = Math.round(snrOf(clean, noisy) * 10) / 10;
        bytes = writeWav(noisy);
        writeFileSync(join(opt.out, 'clips', `${c.id}.wav`), bytes);
      }

      const started = Date.now();
      const heard = await SpeechService.transcribe(bytes.toString('base64'), source.mime, 'te');
      r.sttMs = Date.now() - started;
      r.heard = heard.text;
      r.heardLanguage = heard.languageCode;
      r.sttProvider = heard.provider;
      r.wer = wer(c.text, heard.text);
      r.cer = cer(c.text, heard.text);
      r.unclearMarked = heard.text.includes('[?]');
      for (const e of c.entities) {
        if (entityFound(e, heard.text)) r.entitiesFound++;
        else r.missed.push(e);
      }

      if (opt.chat) {
        const asked = Date.now();
        const reply = await OrchestratorService.processMessage({
          farmerId: 'guest', message: heard.text || c.text, languageCode: 'te', inputMode: 'voice',
        });
        r.chatMs = Date.now() - asked;
        r.reply = reply.reply;
        r.replyLanguage = scriptLanguage(reply.reply);
        r.replyWords = normalize(reply.reply).split(' ').filter(Boolean).length;
        r.asksBack = asksBack(reply.reply);
        r.statesDose = statesDose(reply.reply);
      }
    } catch (err: any) {
      r.error = String(err?.message || err).slice(0, 200);
    }
    results.push(r);
    console.log(`${String(n + 1).padStart(3)}/${cases.length} ${c.id.padEnd(11)} WER ${fmt(r.wer, 2).padStart(4)}  entities ${r.entitiesFound}/${r.entities}  stt ${fmt(r.sttMs)} ms${r.chatMs ? `  chat ${r.chatMs} ms` : ''}${r.error ? `  ERROR ${r.error}` : ''}`);
  }

  writeFileSync(join(opt.out, 'results.json'), JSON.stringify(results, null, 1));
  const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const columns: Array<keyof Result> = ['id', 'category', 'audio', 'reference', 'heard', 'heardLanguage', 'wer', 'cer', 'entitiesFound', 'entities', 'missed', 'sttMs', 'ttsMs', 'snrDb', 'reply', 'replyLanguage', 'replyWords', 'asksBack', 'statesDose', 'chatMs', 'error'];
  writeFileSync(join(opt.out, 'results.csv'), [columns.join(','), ...results.map((r) => columns.map((k) => csvCell(r[k])).join(','))].join('\n'));
  writeFileSync(join(opt.out, 'ratings.csv'), [
    'clip,sentence,naturalness (1-5),pronunciation (1-5),pace (too slow / right / too fast),notes',
    ...[...speech.entries()].filter(([, s]) => s.audio === 'synthetic').map(([id]) => `clips/${id}.wav,${csvCell(allCases.find((c) => c.id === id)?.text)},,,,`),
  ].join('\n'));

  // ---- summary ----
  const groups: Array<[string, Result[]]> = ([
    ['All', results],
    ...(['conversational', 'vocabulary', 'mixed', 'noisy', 'ambiguous'] as const).map((k): [string, Result[]] => [k, results.filter((r) => r.category === k)]),
  ] as Array<[string, Result[]]>).filter(([, rs]) => rs.length > 0);
  const ok = (rs: Result[]) => rs.filter((r) => !r.error);
  const row = ([name, rs]: [string, Result[]]) => {
    const good = ok(rs);
    const ents = good.reduce((a, r) => a + r.entities, 0);
    const found = good.reduce((a, r) => a + r.entitiesFound, 0);
    return `| ${name} | ${rs.length} | ${rs.length - good.length} | ${fmt(mean(good.map((r) => r.wer!)), 2)} | ${fmt(mean(good.map((r) => r.cer!)), 2)} | ${ents ? pct(found / ents) : '—'} | ${pct(mean(good.map((r) => (r.heardLanguage === 'te' ? 1 : 0))))} |`;
  };
  const timing = (label: string, values: number[]) =>
    `| ${label} | ${values.length} | ${fmt(median(values))} | ${fmt(percentile(values, 90))} | ${fmt(Math.max(...values, 0))} |`;
  const chatted = ok(results).filter((r) => r.reply !== undefined);
  const unclear = chatted.filter((r) => r.category === 'ambiguous');
  const answered = chatted.filter((r) => r.category !== 'ambiguous');

  const report = `# KM 360 Telugu voice benchmark

Run: ${new Date().toISOString()}. Cases: ${results.length}. Audio: ${results.filter((r) => r.audio === 'recorded').length} recorded, ${results.filter((r) => r.audio === 'synthetic').length} synthetic (KM 360's own voice).
Speech-to-text, voice and chat: this repository's server code with the configured models.

${results.some((r) => r.audio === 'synthetic') ? '> Synthetic audio is clean studio speech in a standard accent. It shows whether the pipeline works and how fast it is, not how well it hears real Telangana farmers. Recordings from farmers (--audio-dir) are needed for that.\n' : ''}
## Recognition

| Set | Cases | Errors | WER | CER | Critical words heard | Heard as Telugu |
|---|---|---|---|---|---|---|
${groups.map(row).join('\n')}

WER counts Telangana spellings written in standard Telugu (జేయాలె → చేయాలి) as errors; CER is the fairer number for Telugu.

## Answers
${chatted.length ? `
| Check | Result |
|---|---|
| Answer in Telugu | ${pct(mean(chatted.map((r) => (r.replyLanguage === 'te' ? 1 : 0))))} of ${chatted.length} |
| Answer length (words), median / longest | ${fmt(median(chatted.map((r) => r.replyWords!)))} / ${fmt(Math.max(...chatted.map((r) => r.replyWords!)))} |
| Unclear questions answered with a question back | ${unclear.length ? `${pct(mean(unclear.map((r) => (r.asksBack ? 1 : 0))))} of ${unclear.length}` : '—'} |
| Unclear questions answered with an amount anyway | ${unclear.length ? `${unclear.filter((r) => r.statesDose).length} of ${unclear.length}` : '—'} |
| Clear questions that got an amount | ${answered.filter((r) => r.statesDose).length} of ${answered.length} (check each against the knowledge base) |
` : '\nNot run (--no-chat).\n'}
## Speed (ms)

| Step | Count | Median | 90th percentile | Slowest |
|---|---|---|---|---|
${[
    timing('Voice (text to speech, one sentence)', ok(results).filter((r) => r.ttsMs !== undefined).map((r) => r.ttsMs!)),
    timing('Speech to text', ok(results).map((r) => r.sttMs!).filter((v) => v !== undefined)),
    timing('Answer (chat)', chatted.map((r) => r.chatMs!)),
  ].join('\n')}

These are server-side times from this machine; the phone adds its network time, and phone speech recognition (used first in the app) is not measured here.

## Missed critical words
${ok(results).filter((r) => r.missed.length).map((r) => `- ${r.id}: ${r.missed.join(', ')} (heard: "${r.heard}")`).join('\n') || '- None'}

## Errors
${results.filter((r) => r.error).map((r) => `- ${r.id}: ${r.error}`).join('\n') || '- None'}

## For listeners
Rate each clip in ratings.csv (naturalness and pronunciation 1–5, pace). Use farmers or field staff who speak Telangana Telugu.
`;
  writeFileSync(join(opt.out, 'report.md'), report);
  console.log(`\nReport: ${join(opt.out, 'report.md')}`);
  process.exit(0);
}

main().catch((err) => { console.error(err?.message || err); process.exit(1); });
