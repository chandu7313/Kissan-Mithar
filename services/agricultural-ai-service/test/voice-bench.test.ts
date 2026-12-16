/**
 * The voice benchmark's own arithmetic: error rates, critical words, languages, "asks back" and
 * "states an amount", noise at the right loudness, and the test sentences themselves.
 * No network: nothing is synthesised or transcribed.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:voice-bench
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

async function main() {
  const { wer, cer, entityFound, scriptLanguage, asksBack, statesDose, percentile } = await import('../bench/voice/score.js');
  const { addNoise, readWav, writeWav, snrOf } = await import('../bench/voice/audio.js');

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  // ---- scores ----
  assert(wer('వరికి యూరియా ఎప్పుడు వేయాలి?', 'వరికి యూరియా ఎప్పుడు వేయాలి') === 0, 'WER: punctuation does not count');
  assert(Math.abs(wer('వరికి యూరియా ఎప్పుడు వేయాలి', 'వరికి డీఏపీ ఎప్పుడు వేయాలి') - 0.25) < 1e-9, 'WER: one word of four wrong is 0.25');
  assert(cer('జేయాలె', 'చేయాలి') < wer('జేయాలె', 'చేయాలి'), 'CER is gentler than WER on a dialect spelling');
  assert(entityFound('DAP|డీఏపీ', 'ఎకరాకు 50 కిలోల డీఏపీ'), 'critical word: any accepted spelling');
  assert(entityFound('20-20-0', 'ఇరవై ఇరవై సున్నా అంటే 20 20 0'), 'critical word: dashes and spaces are the same');
  assert(!entityFound('పత్తి', 'వరి పంట'), 'critical word: missing is missing');
  assert(scriptLanguage('నా cotton field లో pink bollworm వచ్చింది') === 'te', 'language: Telugu with English words is Telugu');
  assert(scriptLanguage('Apply urea now') === 'en' && scriptLanguage('यूरिया डालें') === 'hi', 'language: English and Hindi');
  assert(asksBack('ఏ పంటకు అండి?') && !asksBack('యూరియా వేయండి.'), 'asks back: a question mark');
  assert(statesDose('ఎకరాకు యాభై కిలోలు వేయండి.') && statesDose('2 ml per litre') && statesDose('25 కిలోల డీఏపీ'), 'amount: numbers in words or digits with a unit');
  assert(!statesDose('ఎన్ని కిలోలు వేయాలో చెప్పడానికి మీ పంట ఏదో చెప్పండి?'), 'amount: asking "how many kilos" is not an amount');
  assert(percentile([5, 1, 3, 2, 4], 50) === 3 && percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90) === 9, 'percentiles');

  // ---- noise ----
  const tone = new Int16Array(24000);
  for (let i = 0; i < tone.length; i++) tone[i] = Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / 24000));
  const clean = { sampleRate: 24000, samples: tone };
  const back = readWav(writeWav(clean));
  assert(back.sampleRate === 24000 && back.samples.length === tone.length && back.samples[100] === tone[100], 'WAV: written and read back unchanged');
  for (const [type, snr] of [['white', 10], ['rumble', 5]] as const) {
    const noisy = addNoise(clean, type, snr, 7);
    const measured = snrOf(clean, noisy);
    assert(Math.abs(measured - snr) < 0.5, `noise: ${type} at ${snr} dB`, measured);
    assert(addNoise(clean, type, snr, 7).samples[500] === noisy.samples[500], `noise: ${type} is the same every run`);
  }
  const other = { sampleRate: 24000, samples: new Int16Array(24000).map((_, i) => Math.round(5000 * Math.sin(i / 7))) };
  assert(Math.abs(snrOf(clean, addNoise(clean, 'crowd', 10, 3, [other])) - 10) < 0.5, 'noise: other people talking at 10 dB');

  // ---- the test sentences ----
  const here = dirname(fileURLToPath(import.meta.url));
  const cases: any[] = JSON.parse(readFileSync(join(here, '../bench/voice/cases.json'), 'utf8')).cases;
  const count = (c: string) => cases.filter((x) => x.category === c).length;
  assert(count('conversational') >= 50 && count('vocabulary') >= 20 && count('mixed') >= 10 && count('noisy') >= 10 && count('ambiguous') >= 10,
    'sentences: at least 50 conversational, 20 vocabulary, 10 mixed, 10 noisy, 10 unclear');
  assert(new Set(cases.map((c) => c.id)).size === cases.length, 'sentences: ids are unique');
  assert(cases.every((c) => c.entities.every((e: string) => entityFound(e, c.text))), 'sentences: every critical word appears in its own sentence',
    cases.filter((c) => !c.entities.every((e: string) => entityFound(e, c.text))).map((c) => c.id));
  assert(cases.filter((c) => c.sameSpeechAs).every((c) => cases.some((o) => o.id === c.sameSpeechAs && o.text === c.text)), 'sentences: noisy cases reuse a clean sentence');
  const conv05 = cases.find((c) => c.id === 'conv-05');
  assert(conv05.entities.every((e: string) => entityFound(e, 'నాకు రెండెకరాల పొలం ఉంది, ఈ యాసంగిల ఏ పంట వేస్తే మంచిది?')),
    'sentences: "రెండెకరాల", the spoken form of "రెండు ఎకరాల", counts as both critical words (first benchmark run, conv-05)');
  assert(cases.filter((c) => c.category !== 'mixed').every((c) => scriptLanguage(c.text) === 'te') && cases.filter((c) => c.category === 'mixed').every((c) => /[a-z]/i.test(c.text)),
    'sentences: Telugu script, and the mixed ones carry English words');

  console.log(`\n📊 Voice benchmark tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
