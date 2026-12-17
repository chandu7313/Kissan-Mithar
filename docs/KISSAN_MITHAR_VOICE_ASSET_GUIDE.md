# Kissan Mithar voice asset guide

How the farmer app's spoken instructions are made, checked, stored, cached and removed.

## 1. Principles

1. **Recorded first, then reviewed synthetic, then dynamic.** A recording by a native speaker always takes priority. When there is none, a neutral synthetic (TTS) clip is generated **once** and reviewed. Audio made on demand is used only for words that cannot be prepared in advance (the farmer's name).
2. **Reviewers can silence any clip.** Every clip plays unless a reviewer marks it **Needs fix**; then it is not played until new audio is published. **OK** records that a native speaker checked it. The voice guide's words are spoken, not shown on screen.
3. **Synthetic audio is labelled.** Every clip records `source: tts | recorded` and its voice (`gemini:Sulafat` or `recorded:<speaker>`). The portal shows "Synthetic voice" or "Recorded voice".
4. **Generated once, reused forever.** Clips are stored by content hash and never regenerated unless their words change.
5. **Farmers' recordings are not kept.** Speech the farmer records (for example their name) is transcribed in memory and discarded.

## 2. Where things live

| What | Where |
|---|---|
| Words for every instruction, in te / hi / kn / en | `services/agricultural-ai-service/src/services/voice/prompts.ts` |
| Studio recordings (optional) | `services/agricultural-ai-service/voice-recordings/<prompt>.<lang>.mp3`, plus an optional `.json` naming the speaker |
| Build script | `services/agricultural-ai-service/scripts/voice-build.ts` (`npm run voice:build`) |
| Clips bundled in the app | `kissan_mithar_app/assets/voice/<prompt>.<lang>.mp3` and `manifest.json` (schema 2) |
| Server clip library | S3 voice bucket, `voice/guide/library.json` and `voice/guide/clips/<sha256>.mp3` |
| Personal greeting audio | S3 voice bucket, `voice/farmers/<farmerId>/<lang>-<hash>.mp3` (private) |
| Review page | Admin portal → Administration → **Voice Clips** (permission `voice.review`) |

### Manifest entry (app and server)

`id` (`<prompt>.<lang>`), `prompt`, `lang`, `text`, `source`, `voice`, `sha256`, `bytes`, `durationMs`, `format` (MP3, mono, 24 kHz, 40 kbps), `version`, optional `segments`, `approval` (`pending` / `approved` / `needs_fix`), `reviewNote`, `reviewedBy`, `reviewedAt`, and cache policy (`bundled` in the app; `immutable` on the server).

## 3. Adding or changing a clip

1. Add or edit the words in `prompts.ts` (all four languages).
2. Optional: put a recording in `voice-recordings/`. It replaces the synthetic clip.
3. `npm run voice:build` generates only new or changed clips. Each synthetic clip is transcribed back and compared with its words; low matches are listed for the reviewer. `--dry` shows what would change; `--check` fails if the app's clips are out of date.
4. Publish to the server (after the deploy that contains the code):
   `npm run voice:build -- --publish --bucket=<voice bucket>`
   New or changed audio arrives as **pending**. Audio that did not change keeps its review.
5. Reviewers check the clips in the portal (section 4).
6. Before an app release: `npm run voice:build -- --sync --bucket=<voice bucket>` copies the approvals into the app's `manifest.json`, but only where the reviewed audio is exactly the bundled audio (same hash).

## 4. Review workflow

- A native speaker of the language opens **Voice Clips**, presses ▶, and reads the words shown.
- **OK**: the clip may be played. **Needs fix**: a short note says what is wrong (for example "the word for mandal is mispronounced"); the clip is not played.
- The decision is tied to the clip's hash: if the audio changed after the reviewer listened, saving is refused and they must listen again.
- Changing a clip's audio resets it to pending; the old approval never carries over to new audio.
- Each decision is recorded in the audit log (`VOICE_CLIP_REVIEWED`).
- Check for: correct words, natural pronunciation (especially Telugu and Kannada place names), calm tone, no cut-off start or end, no background noise.

## 5. How the app decides what to play

1. Before it has ever reached the server, every bundled clip plays except those marked Needs fix in the build.
2. After that, the server's list of playable clips decides (`GET /ai/voice/manifest`, checked at most every 6 hours, 304 when unchanged, saved on the phone so it works offline).
3. A clip missing from the list (marked Needs fix) is not played.
4. If the approved audio is the bundled audio (same hash), it plays from the app with no download.
5. If the server approved newer audio, only that clip is downloaded (`GET /ai/voice/clips/<sha256>`), checked against its hash, and kept on the phone. Two tries, 8 s each; after a failure it is not retried for 5 minutes.
6. The phone keeps at most 15 MB of downloaded clips and drops the least recently used. A damaged file is detected by its hash, deleted, and downloaded again.

## 6. Server caching

- `GET /ai/voice/manifest`: `Cache-Control: public, max-age=300`, ETag, 304.
- `GET /ai/voice/clips/<sha256>`: approved clips only, `public, max-age=31536000, immutable` (a hash never changes meaning).
- Review endpoints: `private`.
- The server verifies each clip's hash when reading it from storage and refuses damaged audio.
- There is no CDN in front of these yet; clips are small and mostly bundled.

## 7. Personal greeting

"Welcome to Kissan Mithar, Ramulu garu!" is two parts:

1. `home.welcome_lead`: a normal reviewed clip.
2. The name part (template `home.greeting_name`: te `{name} గారు!`, hi `{name} जी!`, kn `{name} ಅವರೇ!`, en `{name}!`), made once per farmer by `POST /ai/voice/greeting`.

- The server generates it, transcribes it back, and calls it **reliable** only if the name is heard correctly. Otherwise the app says the plain `home.welcome` and only shows the name.
- Stored privately at `voice/farmers/<farmerId>/<lang>-<hash>.mp3`, marked synthetic. Generated again only when the name or language changes (older files for that language are removed).
- The phone keeps it too, so later launches need no network. Logout removes it from the phone.
- Played once per app launch.
- Names are never written to logs.

## 8. Deletion and retention

- Greeting audio in S3 expires automatically after **180 days** (bucket lifecycle rule `farmer-voice-retention`) and is made again on the next greeting if needed.
- `DELETE /ai/voice/greeting` removes a farmer's greeting audio.
- **Known gap:** there is no account-deletion flow yet. When it is built, it must call `GreetingVoice.deleteFor(farmerId)` (or the route above) for that farmer.

## 9. Native-speaker review checklist (per language)

- [ ] All clips heard by a native speaker
- [ ] Place names and farming words pronounced the local way
- [ ] Numbers and the app name ("Kissan Mithar") pronounced correctly
- [ ] Clips flagged by the build's speech check listened to with extra care
- [ ] `--sync` run before the app release, so the build carries the approvals
