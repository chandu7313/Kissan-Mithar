/**
 * Amounts KM 360 may give: only those written in the verified notes, a tool result or the farmer's own
 * words, for the same product. Telugu, Hindi and English; digits and number words. The notes are the
 * real built-in ones. No network or database.
 *
 * Run: DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run test:grounded-amounts
 */
async function main() {
  const { amountsIn, ungroundedAmounts, withoutAmounts, NO_CHECKED_AMOUNT } = await import('../src/services/ai/grounded-amounts.js');
  const { RAGService } = await import('../src/services/ai/rag.service.js');

  const corpus = (RAGService as any).VERIFIED_KNOWLEDGE_CORPUS as Array<{ crop: string[]; about: string; content: string }>;
  const note = (crop: string, about: string) => corpus.find((n) => n.crop.includes(crop) && n.about === about)!.content;
  const paddyFertilizer = note('Paddy', 'fertilizer');
  const paddyPests = note('Paddy', 'pest');
  const cottonFertilizer = note('Cotton', 'fertilizer');
  const chilliPests = note('Chilli', 'pest');

  let passed = 0, failed = 0;
  const assert = (cond: boolean, name: string, detail?: any) => {
    if (cond) { console.log(`✅ PASS: ${name}`); passed++; }
    else { console.error(`❌ FAIL: ${name}`, detail ?? ''); failed++; }
  };
  /** [value, measure] of every amount in [text]. */
  const read = (text: string) => amountsIn(text).map((a) => [a.value, a.measure]);
  const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
  const unbacked = (reply: string, sources: string) => ungroundedAmounts(reply, sources);

  // ---- reading amounts ----
  assert(same(read('ఎకరానికి ఇరవై ఐదు కిలోల యూరియా'), [[25000, 'mass']]), 'Telugu words: ఇరవై ఐదు కిలోలు is 25 kg', read('ఎకరానికి ఇరవై ఐదు కిలోల యూరియా'));
  assert(same(read('రెండు వందల గ్రాములు'), [[200, 'mass']]) && same(read('రెండున్నర కిలోలు'), [[2500, 'mass']]) && same(read('అర కిలో'), [[500, 'mass']]),
    'Telugu words: రెండు వందల గ్రాములు, రెండున్నర కిలోలు, అర కిలో');
  assert(same(read('పదకొండు పాయింట్ ఏడు శాతం'), [[11.7, 'percent']]), 'Telugu words: పదకొండు పాయింట్ ఏడు శాతం is 11.7%', read('పదకొండు పాయింట్ ఏడు శాతం'));
  assert(same(read('ఒక ఇరవై కిలోలు యూరియా'), [[20000, 'mass']]), '"ఒక ఇరవై" (about twenty) is 20, not 21', read('ఒక ఇరవై కిలోలు యూరియా'));
  assert(same(read('ढाई किलो यूरिया'), [[2500, 'mass']]) && same(read('दो सौ पचास ग्राम'), [[250, 'mass']]) && same(read('२५ किलो'), [[25000, 'mass']]),
    'Hindi: ढाई किलो, दो सौ पचास ग्राम, and Devanagari digits');
  assert(same(read('25kg urea, 2ml/Litre, 11.7%'), [[25000, 'mass'], [2, 'volume'], [11.7, 'percent']]), 'digits joined to units: 25kg, 2ml/Litre, 11.7%');
  assert(same(read('20-25 కిలోల యూరియా'), [[25000, 'mass'], [20000, 'mass']]) && same(read('20 నుంచి 25 రోజులు'), []),
    'a range gives both amounts; days are not an amount', read('20-25 కిలోల యూరియా'));
  assert(read('120:60:40 kg/ha, 19:19:19 or 18-46-0').length === 0, 'fertilizer grades are not amounts');
  assert(read('10 కిలోమీటర్ల దూరంలో, 5 మి.మీ. వాన').length === 0, 'kilometres and millimetres of rain are not amounts');

  // ---- the benchmark's replies ----
  const conv02 = 'వరి నాటి 20 నుంచి 25 రోజుల మధ్య పిలకలు తొడిగే దశలో ఎకరానికి 25 కిలోల యూరియా వేసుకోవాలి. పొలంలో నీరు తీసేసి, తగినంత తేమ ఉన్నప్పుడు మాత్రమే యూరియా చల్లండి. Potash కూడా వేయాలనుకుంటున్నారా?';
  const conv04 = 'మిర్చిలో తామర పురుగు నివారణకు లీటరు నీటికి రెండు మిల్లీలీటర్ల ఫిప్రోనిల్ ఐదు శాతం మందు కలిపి పిచికారీ చేయండి. లేదా లీటరు నీటికి ఒక మిల్లీలీటరు స్పైనటోరం పదకొండు పాయింట్ ఏడు శాతం మందు కూడా వాడుకోవచ్చు.';
  const bad02 = unbacked(conv02, paddyFertilizer);
  assert(bad02.length === 1 && bad02[0].value === 25000 && same(bad02[0].products, ['urea']) && bad02[0].sentence === 0,
    'benchmark conv-02: "25 kg urea" is not in the paddy note (its 25 kg is P2O5)', bad02);
  assert(unbacked(conv04, chilliPests).length === 0, 'benchmark conv-04: the chilli doses are the note\'s own', unbacked(conv04, chilliPests));
  assert(unbacked(conv04, paddyFertilizer).length === 4, 'the same chilli doses with only the paddy note behind them are not backed');
  assert(unbacked('లీటరు నీటికి రెండు మిల్లీలీటర్ల స్పైనటోరం కలపండి.', chilliPests).length === 1,
    'an amount the note gives for another chemical (2 ml is fipronil\'s) is not backed for spinetoram');

  // ---- what backs an amount ----
  assert(unbacked('మీ దగ్గర ఉన్న 2 బస్తాల యూరియా ఒక ఎకరానికి సరిపోతుంది.', 'నా దగ్గర 2 బస్తాల యూరియా ఉంది, ఎంత పొలానికి సరిపోతుంది?').length === 0,
    'the farmer\'s own amount may be said back');
  const tool = 'Fertilizer Formulation Engine for 2 acres of paddy (tillering): recommended inputs: Urea (65 kg), DAP (50 kg).';
  assert(unbacked('మీ రెండు ఎకరాలకు 65 కిలోల యూరియా, 50 కిలోల డీఏపీ వేయండి.', tool).length === 0, 'a tool result\'s amounts may be said');
  assert(unbacked('ఎకరానికి 32.5 కిలోల యూరియా వేయండి.', tool).length === 1, 'an amount worked out from a tool result (65 kg ÷ 2 acres) is not backed');
  assert(unbacked('65 కిలోల యూరియా వేయండి.', 'recommended inputs: Urea (65.2 kg)').length === 0, 'kilos rounded the way people say them are the same amount');
  assert(unbacked('ఎకరానికి అర కిలో కాపర్ ఆక్సీక్లోరైడ్ 200 లీటర్ల నీటిలో కలిపి పిచికారీ చేయండి.', paddyPests).length === 0,
    'half a kilo is the note\'s 500 grams; the 200 litres of water are not a dose');
  assert(unbacked('पत्ती झुलसा में प्रति एकड़ 500 ग्राम कॉपर ऑक्सीक्लोराइड 200 लीटर पानी में मिलाकर छिड़काव करें।', paddyPests).length === 0,
    'Hindi: the note\'s copper dose with its water');
  assert(unbacked('पत्ती झुलसा में प्रति एकड़ 1 किलो कॉपर ऑक्सीक्लोराइड छिड़कें।', paddyPests).length === 1, 'Hindi: a doubled copper dose is not backed');
  assert(unbacked('रोपाई के 20-25 दिन बाद प्रति एकड़ 25 किलो यूरिया डालें।', paddyFertilizer).length === 1, 'Hindi: conv-02\'s urea dose is not backed');
  assert(unbacked('एक लीटर पानी में 2 मिली फिप्रोनिल मिलाकर छिड़काव करें।', chilliPests).length === 0, 'Hindi: the chilli note\'s fipronil dose');
  assert(unbacked('Apply 50 kg DAP per acre at puddling and 20 kg zinc sulphate once in three seasons.', paddyFertilizer).length === 0,
    'English: the paddy note\'s DAP and zinc doses');
  assert(unbacked('Apply 50 kg urea per acre.', paddyFertilizer).length === 1, 'English: 50 kg is in the note, but not for urea');
  assert(unbacked('పత్తి పూత దశలో ఎకరానికి 35 కిలోల యూరియా, 20 కిలోల పొటాష్ వేయండి.', cottonFertilizer).length === 0
    && unbacked('పత్తి పూత దశలో ఎకరానికి 35 కిలోల పొటాష్ వేయండి.', cottonFertilizer).length === 1,
    'cotton: urea and potash as the note gives them; the two swapped is not backed');

  // ---- what is not a dose ----
  assert(unbacked('యూరియా ఇప్పుడు చల్లకండి, రేపు వాన పడే అవకాశం 70 శాతం ఉంది.', '').length === 0, 'a chance of rain in percent is not checked');
  assert(unbacked('ఒక లీటరు నీటికి 2 మి.లీ. ఫిప్రోనిల్ కలిపి పిచికారీ చేయండి.', chilliPests).length === 0
    && amountsIn('ఒక లీటరు నీటికి 2 మి.లీ. ఫిప్రోనిల్ కలపండి.').every((a) => a.sentence === 0),
    'the litre of water is not a dose, and "మి.లీ." does not end the sentence');
  assert(unbacked('ఫిప్రోనిల్ పిచికారీకి 15 లీటర్ల ట్యాంకు వాడండి.', chilliPests).length === 0, 'a 15-litre sprayer tank is not a dose');
  assert(unbacked('15 లీటర్ల ట్యాంకుకు 30 మి.లీ. ఫిప్రోనిల్ కలపండి.', chilliPests).length === 1,
    'a per-tank amount worked out from the per-litre dose is not backed: only written amounts are');
  assert(unbacked('ఒక బస్తా యూరియా ధర 266 రూపాయలు.', '').length === 0, 'a price per bag is not a dose');
  assert(unbacked('యూరియా పిలకల దశలో వేయాలి. ఎకరానికి 10 కిలోల విత్తనం సరిపోతుంది.', '').length === 0
    && unbacked('ఎకరానికి 25 క్వింటాళ్ల దిగుబడి వస్తుంది.', '').length === 0,
    'seed and yield are not doses, even after urea is named');

  // ---- amounts without a product beside them ----
  assert(unbacked('యూరియా పిలకల దశలో వేయాలి. ఎకరానికి 25 కిలోలు చాలు.', paddyFertilizer).length === 1,
    'kilos after urea was named are urea\'s, and not backed');
  assert(unbacked('ఎకరానికి 3 కిలోల మందు చల్లండి.', paddyFertilizer).length === 1, 'kilos of an unnamed "medicine" must still be written somewhere');
  assert(unbacked('ఎకరానికి 25 కిలోలు వేయండి.', '').length === 0, 'kilos of nothing named (no product, no fertilizer word) are left alone');

  // ---- cutting what nothing backs ----
  const cut = withoutAmounts(conv02, bad02, 'te');
  assert(cut.startsWith(NO_CHECKED_AMOUNT.te) && !cut.includes('25 కిలోల') && cut.includes('తేమ') && cut.endsWith('వేయాలనుకుంటున్నారా?'),
    'the sentence with the unbacked amount becomes a pointer to the agriculture officer; the rest is kept', cut);
  assert(unbacked(cut, paddyFertilizer).length === 0, 'what is left gives no unbacked amount');
  assert(withoutAmounts('Apply 50 kg urea per acre.', unbacked('Apply 50 kg urea per acre.', paddyFertilizer), 'xx') === NO_CHECKED_AMOUNT.en,
    'a reply that was only the amount becomes the pointer (English when the language has none)');

  console.log(`\n📊 Grounded amounts tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
