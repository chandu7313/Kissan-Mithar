/**
 * KM 360's knowledge lookup: Telugu, Hindi and English questions find the right verified notes, and
 * small talk or other crops get none (so the AI is not sent text it does not need).
 * The database is stubbed; nothing is read or written.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:rag
 */
async function main() {
  const { prisma } = await import('../src/config/db.js');
  const { RAGService, cropsIn, topicsIn } = await import('../src/services/ai/rag.service.js');

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };

  // No database rows unless a test says so; every lookup is recorded.
  const dbCalls: any[] = [];
  let dbRows: any[] | Error = new Error('no database');
  (prisma as any).knowledgeChunk = {
    findMany: async (args: any) => {
      dbCalls.push(args);
      if (dbRows instanceof Error) throw dbRows;
      return dbRows;
    },
  };
  const ask = (q: string, crop?: string) => RAGService.queryKnowledge(q, crop);
  const sources = (hits: Array<{ sourceName: string }>) => hits.map((h) => h.sourceName).join(' | ');

  // ---- words ----
  assert(cropsIn('నా పత్తి ఆకులు ముడుచుకుపోతున్నాయి').join() === 'Cotton', 'crop: Telugu cotton', cropsIn('నా పత్తి'));
  assert(cropsIn('धान में कौन सी खाद डालें').join() === 'Paddy', 'crop: Hindi paddy');
  assert(cropsIn('naa vari ki emi veyali').join() === 'Paddy', 'crop: Telugu in English letters');
  assert(cropsIn('what is the price today').length === 0, 'crop: "price" is not rice');
  assert(topicsIn('పత్తికి ఏ ఎరువు వేయాలి').join() === 'fertilizer', 'topic: Telugu fertilizer');
  assert(topicsIn('मिर्च की पत्ती मुड़ रही है').join() === 'pest', 'topic: Hindi leaf curl');
  assert(topicsIn('హలో సార్, బాగున్నారా?').length === 0, 'topic: a greeting is about nothing');

  // ---- built-in notes ----
  let hits = await ask('నా పత్తి ఆకులు ముడుచుకుపోతున్నాయి, ఏం చేయాలి?');
  assert(hits.length === 1 && /CICR/.test(hits[0].sourceName) && /Leaf Curl/.test(hits[0].content),
    'Telugu cotton leaf curl finds the cotton pest note', sources(hits));

  hits = await ask('धान में कितना यूरिया डालें?');
  assert(hits.length === 1 && /Rice/.test(hits[0].sourceName) && /NPK/.test(hits[0].content),
    'Hindi paddy urea finds the paddy fertilizer note', sources(hits));

  hits = await ask('ఏ ఎరువు వేయాలి?', 'Chilli');
  assert(hits.length === 0, 'no chilli fertilizer note: nothing is made up from another crop', sources(hits));

  hits = await ask('ఆకుల మీద మచ్చలు వచ్చాయి', 'Paddy');
  assert(hits.length === 1 && /Bacterial Leaf Blight/.test(hits[0].content) && hits[0].similarity < 0.9,
    'no crop named: the farmer\'s main crop is used', sources(hits));

  hits = await ask('PM Kisan డబ్బులు ఎప్పుడు వస్తాయి?');
  assert(hits.length === 1 && /PM-KISAN/.test(hits[0].content), 'schemes need no crop', sources(hits));

  const calls = dbCalls.length;
  hits = await ask('హలో సార్, బాగున్నారా?', 'Cotton');
  assert(hits.length === 0 && dbCalls.length === calls,
    'small talk gets no notes and no database lookup, even for a cotton farmer', { hits: hits.length, db: dbCalls.length - calls });

  hits = await ask('పత్తికి ఏ ఎరువు వేయాలి?');
  assert(hits.length === 1 && hits[0].content.includes('Urea'), 'Telugu cotton fertilizer finds the cotton schedule', sources(hits));

  const paddyPest = (await ask('paddy blight spray')).map((h) => h.content).join(' ');
  assert(!/streptocycline/i.test(paddyPest), 'the banned antibiotic Streptocycline is never advised', paddyPest);

  // ---- database ----
  dbRows = [{ content: 'Thrips: blue sticky traps.', document: { sourceName: 'PJTSAU Chilli Leaflet', applicableCrops: ['Chilli'] } }];
  hits = await ask('మిర్చి పురుగు తెగులు');
  const where = dbCalls[dbCalls.length - 1]?.where;
  assert(hits.length === 1 && hits[0].sourceName === 'PJTSAU Chilli Leaflet', 'verified documents in the database come first', sources(hits));
  assert(where?.document?.isVerified === true && where.document.applicableCrops.hasSome.includes('Chilli')
    && where.OR.some((o: any) => o.content.contains === 'pest'),
  'the database is searched for the crop and topic of the question, verified documents only', where);
  assert(dbCalls[dbCalls.length - 1]?.take === 2, 'at most 2 notes are read');
  dbRows = [];
  hits = await ask('cotton whitefly');
  assert(hits.length === 1 && /CICR/.test(hits[0].sourceName), 'an empty database falls back to the built-in notes', sources(hits));

  console.log(`\n📊 Knowledge lookup tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
