# KM 360: capability status and test report

Date: 2026-12-16. Updated for the voice engine (branch `feat/km360-voice-engine`).

**Verdict: not production-ready yet.** The core voice-first chat works and is well tested. Several items in the readiness list are still unverified, depend on infrastructure, or need an external decision (see "Blocking production readiness").

## How KM 360 works today

| Step | What does it | Fallback |
|---|---|---|
| Microphone, voice detection, silence stop | Phone speech recognition (live words, `te-IN` by default); the recorder stops after 1.4 s of silence | Recorder audio sent to `/ai/transcribe` |
| Speech-to-text | Phone recognition first; server: Gemini, then Groq Whisper, then Gemini lite | Typing |
| Language | Farmer's choice (Telugu by default, saved on the phone); an English sentence does not switch it | — |
| Intent and context | Typed step (`agent/understand.ts`, Gemini Flash-Lite, checked JSON): one of 19 intents, crop, stage, season, place and request details. Conversation state kept per conversation (guests: sent back by the app). Farmer profile and last 6 messages | Word lists (`IntentService`); nothing narrowed |
| Knowledge | `RAGService`: verified documents in the database, else 6 built-in notes | No notes |
| Reasoning and tools | Gemini 3.8 Flash (low thinking), then Gemini lite, then Groq, then offline rules; 11 data tools and 6 service tools, only those the intent needs. Every call goes through the tool runner (argument check, login, time limit, audit line) | Offline rule answers |
| Reply | 1–3 short spoken sentences, at most about 40 words | Tool messages as written |
| Text-to-speech | Gemini TTS (`GEMINI_TTS_MODEL`, voice `Sulafat`), cached | Phone voice |
| Playback | Text and voice appear together; tapping the mic or Stop interrupts | Text only |

Model names, voice and service URLs come from environment variables (`src/config/env.ts`). Keys stay on the server.

## Capabilities

**Live** means a real backend call, ending in an action the farmer confirms. **Pilot** means it works, but its accuracy or data is not yet validated. **Planned** means it is not built.

| # | Capability | Status | What is behind it |
|---|---|---|---|
| 1 | Crop planning and advisory | Pilot | `ml_recommend_crop` (KM 360 ML service); model accuracy not validated in the field |
| 2 | Soil intelligence | Pilot | `ml_analyze_soil` |
| 3 | Fertilizer guidance | Pilot / Live | `ml_recommend_fertilizer` (pilot); `request_fertilizer_plan` request card (live) |
| 4 | Disease and pest diagnosis | Pilot | `ml_predict_disease`; the model reports `UNVALIDATED_PROTOTYPE` and declines when unsure |
| 5 | Crop image analysis | Pilot | Same model. The answer is never presented as a confirmed diagnosis |
| 6 | Spray guidance and precautions | Pilot | Knowledge notes and weather spray advice only. No dedicated tool |
| 7 | Weather insights and alerts | Live | `get_weather_forecast`, live data only, never simulated. No push alerts from KM 360 |
| 8 | Labour discovery and requests | Live | `book_labour`: card, then farmer confirms, then field service |
| 9 | Machinery discovery and requests | Pilot | `book_machinery` checks availability. No booking from chat; KM 360 no longer opens the Farm Machinery screen (it lists sample providers) |
| 10 | Expert consultation | Live | `book_expert_call` (voice, video or chat) |
| 11 | Field visit requests | Planned | No tool. KM 360 can offer an expert call instead |
| 12 | Mandi prices | Live | `get_mandi_prices` (marketplace data): market, date and prices reach the AI; prices over 3 days old are called old. Says "no data" rather than guess |
| 13 | Crop procurement enquiries | Live (selling side) | `sell_crop` listing card; buying opens the crop market section |
| 14 | Agri Bazaar discovery | Live | `search_products` |
| 15 | General agricultural education | Pilot | AI answer grounded only in the 6 built-in notes. Too small a knowledge base |

No request is ever reported as done unless the backend confirms it. A reply that claims a card without making one is replaced (`claimsRequestCard`).

## Test results

All of these were run on this branch.

| Suite | Result |
|---|---|
| App, KM 360 (`test/km360_assistant_test.dart`, `test/km360_live_orchestrator_test.dart`) | 57 passed |
| App, full suite | 176 passed; 15 old failures outside KM 360 (home, notifications, profile, weather, widget_test). Not touched by this work |
| AI service, `npm test` (all 17 suites) | 570 passed, 0 failed |
| `flutter analyze`, `tsc --noEmit` | Clean (old style notes only) |

`npm test` now runs every AI service suite, so CI runs them on each change.

## Voice engine

| Step | Now |
|---|---|
| States | Ready, listening, understanding (transcribing), thinking, speaking, **stopped** (the farmer cut KM 360 off), error; **No internet** is shown in the header |
| Interrupting | Tapping the mic stops the voice at once. While KM 360 is **thinking**, asking again drops the old answer (it is never shown or said) |
| Feedback loop | None possible: the mic and the speaker are never on together (the farmer taps to talk) |
| Speech recognition | Phone recognition (te-IN) with live words; server fallback marks words it cannot make out as `[?]` and never guesses crop, chemical, number or place names |
| Unclear questions | Spoken questions tell the AI to ask the farmer to repeat an unclear crop, chemical, quantity or place |
| Pronunciation | `src/services/ai/voice/pronunciation.ts`: units and terms said in Telugu or Hindi (50 kg as 50 కిలోలు, DAP as డీఏపీ, ₹7,500 as 7500 రూపాయలు). The chat text is unchanged |
| Pace | `TTS_PACE=slow` for a slower voice with pauses; normal by default |
| Speed | The first sentence is voiced first, while the rest is made. Answers wait for their voice so they arrive together. Clips are cached |
| Measuring | Every turn is printed as one `[KM 360 voice]` line: mic open, end of speech, words, answer, voice, first sound, total, and whether it was interrupted or failed. The server logs speech-to-text, AI, tools and voice times |
| Not built | Streaming recognition and streaming voice (needs infrastructure, below); voice barge-in while KM 360 talks (it would need echo cancellation; tapping works); phone-voice fallback without the pronunciation dictionary |

**Benchmark:** `services/agricultural-ai-service/bench/voice` has 100 Telugu sentences: 50 conversational, 20 vocabulary, 10 mixed Telugu-English, 10 noisy and 10 unclear. It runs from GitHub Actions (**KM 360 voice benchmark**) or locally, and reports:
- word and character error rates;
- critical words heard;
- language;
- whether unclear questions are asked back;
- the time for each step;
- a rating sheet for listeners.

**First run** (10 conversational sentences, voiced by KM 360 itself, not farmers):

| Measure | Result |
|---|---|
| Word / character error rate | 0.30 / 0.08. Most word errors are Telangana words written in standard Telugu |
| Critical words heard | 90% |
| Heard and answered in Telugu | 100% |
| Median time: voice, speech to text, chat | 2.5 s, 2.2 s, 3.1 s |

- **Missed critical word:** the only one was "రెండెకరాల", the spoken form of "రెండు ఎకరాల". It now counts as heard.
- **Invented amount:** one answer (conv-02) gave an amount the notes do not have; see below.
- **Targets:** set them from a full run and from recordings of real farmers.

## Amounts only from the notes

In conv-02 KM 360 told the farmer "25 kilos of urea per acre" for paddy. The paddy note gives no urea amount; its 25 kg is phosphate (P2O5). The prompt already forbade invented doses, so a check in code now backs it up (`src/services/ai/grounded-amounts.ts`):

- **What it reads:** every amount in a reply, in Telugu, Hindi or English, in digits or words ("ఇరవై ఐదు కిలోలు"), and the product it is for.
- **What passes:** an amount of a fertilizer or chemical must be written for that same product in the verified notes, a tool result or the farmer's own words.
  - The same amount in another unit counts ("అర కిలో" for 500 g).
  - A worked-out amount does not: nitrogen turned into urea, a total split per acre, or a per-litre dose multiplied per tank.
- **What is not checked:** water, tanks, seed, yield, prices and rain chances.
- **When a reply fails:** the AI is asked once to say it without that amount. That adds about 2–4 s, and only to those replies. If it still fails, those sentences become "no checked amount; ask your agriculture officer or KVK".
- **Logs:** each turn records what happened (`amountsFix`).

## Agent core

The spec "AI Agent and Farming Service Execution", phase 1 (`src/services/ai/agent/`, `tools/runner.ts`):

- **Typed intent.** A fast Gemini Flash-Lite call returns JSON checked with zod: one of 19 intents, crop, stage, season, place, request details and what is missing. A bad field is dropped, not the answer. If the call fails or is unsure (below 0.6), the old word lists decide and every tool stays available.
- **Conversation state.** Crop, stage, season, place and the details of a request being filled in. Kept in the farmer's own conversation (`ConversationSession.metadata`, no migration); a guest's app sends it back each turn, and it is checked and never stored. Ignored after 7 days idle. Notes are looked up for the conversation's crop, so "ఇప్పుడు ఏ ఎరువు వేయాలి?" after "నా పత్తి…" gets cotton's notes.
- **Tools per intent.** The reply model is offered only the tools the intent needs (always with an expert call and opening the app).
- **Tool runner.** Arguments checked against each tool's parameters; requests in the farmer's name need a login (guests are asked to log in); a time limit per tool; one `km360.tool` audit line per call with a hashed farmer id and none of the farmer's words.
- **Claims check.** A reply may not say anything was booked, confirmed or sent, or count providers no search returned. One rewrite, then the claim is cut.
- **Mandi and weather.** The AI gets the mandi rows with their dates and is told when they are old; weather keeps the current reading apart from the forecast.
- **Not yet (phases 2 and 3):** searching registered labour teams, machinery owners and experts; phone numbers only for providers who agreed; machinery and field-visit requests; duplicate protection; stale cards; expired sessions.

## Readiness checklist

| Item | State | Evidence |
|---|---|---|
| Telugu voice input | Partly verified | Tests. Live recognition not yet tried on a real Android phone; some iPhones lack Telugu and fall back to recording |
| Telugu understanding | Verified | Production chat answered Telugu questions in Telugu |
| Telugu natural voice | Verified | Production `/ai/speak` returned Telugu audio. Takes 5–7 s per reply |
| Language switching | Verified | Unit, widget and headless browser tests |
| Multi-turn and follow-ups | Verified in tests | Last 6 messages, plus the conversation state (crop, stage, request details) for logged-in farmers and guests. Not yet checked in production |
| Interrupting speech | Verified in tests | Mic and Stop cancel voice. Late voice clips are dropped. Asking again while thinking drops the old answer |
| Slow network | Partly verified | Voice wait capped at 8 s, turn budget 21 s. Not tested on a throttled phone |
| Provider failure | Verified in tests | Gemini, then lite, then Groq, then offline rules. Phone voice when TTS fails |
| Concurrent users | Not verified | Lambda limit raised to 1000. No load test run |
| Image upload | Verified in tests | The disease model itself is an unvalidated prototype |
| Knowledge retrieval | Verified in tests | Only 6 notes. Doses not yet reviewed by an agronomist |
| Amounts only from notes or tools | Verified in tests | Prompt rule and a code check. The first benchmark run's invented urea amount is now caught |
| Service execution | Verified in tests | Real requests were not submitted on purpose |
| Auth and conversation ownership | Verified in tests | Other farmers' sessions return 404. Guests get no saved history |
| Security and privacy | Partly verified | Keys server-only, rate and token limits, logs carry no farmer words. No retention policy yet. KM 360 does not save farm memory (nothing calls `updateFarmerMemory`), so no consent step exists yet |
| Mobile layout | Verified | 360 and 390 pt screens |
| Performance | Measured | AI reply 2.3–4.4 s (was 11.6 s); voice adds 5–7 s |
| Telugu voice benchmark | First run | 10 of 100 sentences, synthetic audio. Needs a full run, farmer recordings and listener ratings |
| Production deployment | Chat redesign (PR #18), voice engine (PR #19) and amounts check (PR #21) deployed. Agent core not yet merged | Production chat and voice checked after each deploy |

## Blocking production readiness

1. **Agronomist review of the knowledge notes.** The 6 built-in notes contain chemical doses whose sources (for example "PJTSAU Package of Practices 2026") could not be checked. Streptocycline was removed because India has banned antibiotics on crops.
2. **Real-device voice test and benchmark.** Run the voice benchmark, record farmers saying the 100 sentences on low-cost Android phones (with rural-network conditions), have listeners fill in the rating sheet, then set latency and accuracy targets.
3. **Load test** of `/ai/chat` and `/ai/speak` at expected peak use.
4. **Voice speed.** Gemini TTS takes 5–7 s. Google Cloud Text-to-Speech has Telugu voices and streams audio, but it needs Google Cloud credentials and a listening comparison with farmers.
5. **Streaming replies.** API Gateway (HTTP API) and Lambda return the whole reply at once. Streaming needs a Lambda function URL with response streaming, or a WebSocket API.
6. **Retention policy** for conversations and voice, and a consent step before KM 360 starts saving farm memory.
7. **Rotate the Gemini keys** that were shared in chat.
8. **Native-speaker review** of the 100 benchmark sentences and the pronunciation dictionary.
