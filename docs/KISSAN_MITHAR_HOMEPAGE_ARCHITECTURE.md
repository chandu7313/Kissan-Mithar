# Kissan Mithar homepage architecture

The main screen of the **Kissan Mithar** app. KM 360 is one service on it.

## 1. Personal welcome

"కిసాన్ మిథార్‌కు స్వాగతం, రాములు గారు!" (in the farmer's language) is made of two parts:

1. The lead-in "Welcome to Kissan Mithar,": a normal reviewed voice clip, bundled with the app.
2. The farmer's name with the right honorific (గారు / जी / ಅವರೇ): made **once** by `POST /ai/voice/greeting`, checked by speech-to-text, and kept on the server (private, 180-day retention) and on the phone.

**When it plays:**
- Once per app launch, after sign-in; not again when switching tabs.
- Not when the voice is muted. Mute is remembered and changed from the voice buttons on any screen.
- If the name can't be said clearly, or the server can't be reached, the plain "Welcome to Kissan Mithar!" plays.
- The greeting's words are not shown on screen (owner's decision); only the voice says them.

Code:
- `lib/features/home/presentation/widgets/home_greeting.dart`
- `lib/core/voice/greeting_voice.dart`
- server: `services/agricultural-ai-service/src/services/voice/greeting.ts`

See `KISSAN_MITHAR_VOICE_ASSET_GUIDE.md`.

## 2. Layout priorities

1. Greeting (spoken).
2. KM 360 voice assistant: the large microphone entry.
3. Main Kissan Mithar services: orchard planning, fertilizer guide, disease help, labour, machinery, Agri Bazaar.
4. Crop and farm-service shortcuts.
5. Weather, shown only when live data is available; never invented.
6. Farmer location: from the confirmed profile location.
7. Profile and settings, through the bottom navigation.

**Rules:**
- Large icons with short labels, few primary actions, and no admin features in the farmer app.
- Show no made-up weather, crop, service or market data. Existing working service modules are kept as they are.

## 3. Outstanding

- Some older service forms still prefill "Gadwal" as a default address. Clean these up module by module, using the farmer's confirmed location instead.
- The home layout order should be reviewed with farmers in the field; no layout changes were made in this phase beyond the greeting.
