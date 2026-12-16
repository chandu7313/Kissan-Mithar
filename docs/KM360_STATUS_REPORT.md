# KM 360: capability status and test report

Date: 2026-12-16. Branch `feat/km360-chat-design`, not yet deployed.

**Verdict: not production-ready yet.** The core voice-first chat works and is well tested. Several items in the readiness list are still unverified, depend on infrastructure, or need an external decision (see "Blocking production readiness").

## How KM 360 works today

| Step | What does it | Fallback |
|---|---|---|
| Microphone, voice detection, silence stop | Phone speech recognition (live words, `te-IN` by default); the recorder stops after 1.4 s of silence | Recorder audio sent to `/ai/transcribe` |
| Speech-to-text | Phone recognition first; server: Gemini, then Groq Whisper, then Gemini lite | Typing |
| Language | Farmer's choice (Telugu by default, saved on the phone); an English sentence does not switch it | — |
| Intent and context | `IntentService` (rules); farmer profile, memory and last 6 messages | — |
| Knowledge | `RAGService`: verified documents in the database, else 6 built-in notes | No notes |
| Reasoning and tools | Gemini 3.8 Flash (low thinking), then Gemini lite, then Groq, then offline rules; 11 data tools and 6 service tools with validated arguments | Offline rule answers |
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
| 9 | Machinery discovery and requests | Pilot | `book_machinery` checks availability and opens the rental section. No booking from chat |
| 10 | Expert consultation | Live | `book_expert_call` (voice, video or chat) |
| 11 | Field visit requests | Planned | No tool. KM 360 can offer an expert call instead |
| 12 | Mandi prices | Live | `get_mandi_prices` (marketplace data). Says "no data" rather than guess |
| 13 | Crop procurement enquiries | Live (selling side) | `sell_crop` listing card; buying opens the crop market section |
| 14 | Agri Bazaar discovery | Live | `search_products` |
| 15 | General agricultural education | Pilot | AI answer grounded only in the 6 built-in notes. Too small a knowledge base |

No request is ever reported as done unless the backend confirms it. A reply that claims a card without making one is replaced (`claimsRequestCard`).

## Test results

All of these were run on this branch.

| Suite | Result |
|---|---|
| App, KM 360 (`test/km360_assistant_test.dart`) | 45 passed |
| App, full suite | 15 old failures outside KM 360 (home, notifications, profile, weather, widget_test). Not touched by this work |
| AI service: agricultural, voice, orchestrator, km360-chat, sessions, tools, service-actions, limits, gemini, rag | 8, 43, 43, 43, 24, 44, 62, 25, 26, 19 passed, 0 failed |
| `flutter analyze`, `tsc --noEmit` | Clean (3 old style notes) |

CI does not run the AI service test suites; they were run by hand.

## Readiness checklist

| Item | State | Evidence |
|---|---|---|
| Telugu voice input | Partly verified | Tests. Live recognition not yet tried on a real Android phone; some iPhones lack Telugu and fall back to recording |
| Telugu understanding | Verified | Production chat answered Telugu questions in Telugu |
| Telugu natural voice | Verified | Production `/ai/speak` returned Telugu audio. Takes 5–7 s per reply |
| Language switching | Verified | Unit, widget and headless browser tests |
| Multi-turn and follow-ups | Verified in tests | Last 6 messages are sent. Not re-checked in production this round |
| Interrupting speech | Verified in tests | Mic and Stop cancel voice. Late voice clips are dropped |
| Slow network | Partly verified | Voice wait capped at 8 s, turn budget 21 s. Not tested on a throttled phone |
| Provider failure | Verified in tests | Gemini, then lite, then Groq, then offline rules. Phone voice when TTS fails |
| Concurrent users | Not verified | Lambda limit raised to 1000. No load test run |
| Image upload | Verified in tests | The disease model itself is an unvalidated prototype |
| Knowledge retrieval | Verified in tests | Only 6 notes. Doses not yet reviewed by an agronomist |
| Service execution | Verified in tests | Real requests were not submitted on purpose |
| Auth and conversation ownership | Verified in tests | Other farmers' sessions return 404. Guests get no saved history |
| Security and privacy | Partly verified | Keys server-only, rate and token limits, logs carry no farmer words. No retention policy yet. KM 360 does not save farm memory (nothing calls `updateFarmerMemory`), so no consent step exists yet |
| Mobile layout | Verified | 360 and 390 pt screens |
| Performance | Measured | AI reply 2.3–4.4 s (was 11.6 s); voice adds 5–7 s |
| Production deployment | Not done | Branch is 6 commits ahead, not merged |

## Blocking production readiness

1. **Agronomist review of the knowledge notes.** The 6 built-in notes contain chemical doses whose sources (for example "PJTSAU Package of Practices 2026") could not be checked. Streptocycline was removed because India has banned antibiotics on crops.
2. **Real-device voice test.** Live Telugu recognition needs a test on low-cost Android phones in the field.
3. **Load test** of `/ai/chat` and `/ai/speak` at expected peak use.
4. **Voice speed.** Gemini TTS takes 5–7 s. Google Cloud Text-to-Speech has Telugu voices and streams audio, but it needs Google Cloud credentials and a listening comparison with farmers.
5. **Streaming replies.** API Gateway (HTTP API) and Lambda return the whole reply at once. Streaming needs a Lambda function URL with response streaming, or a WebSocket API.
6. **Retention policy** for conversations and voice, and a consent step before KM 360 starts saving farm memory.
7. **Rotate the Gemini keys** that were shared in chat.
8. **Run the AI service tests in CI.**
