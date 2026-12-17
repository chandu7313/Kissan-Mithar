/**
 * Every sentence the app's voice guide says, in each language. This file is the one source:
 * `npm run voice:build` turns the fixed prompts into the MP3 files bundled in the app (and the
 * matching Dart text table), and the server fills in the templates (a farmer's name) on demand.
 *
 * The texts must be checked by native speakers before release. Change a text, then run
 * `npm run voice:build`: only clips whose words changed are made again.
 */

export const VOICE_LANGS = ['en', 'te', 'hi', 'kn'] as const;
export type VoiceLang = (typeof VOICE_LANGS)[number];

export const isVoiceLang = (value: unknown): value is VoiceLang =>
  typeof value === 'string' && (VOICE_LANGS as readonly string[]).includes(value);

/** BCP-47 tags the app and the name extractor report (en-IN, te-IN, ...). */
export const LANG_TAG: Record<VoiceLang, string> = { en: 'en-IN', te: 'te-IN', hi: 'hi-IN', kn: 'kn-IN' };

/**
 * How the guide sounds. Part of every clip's cache key, so changing it makes new audio.
 * Slower and simpler than KM 360's chat voice: these are first steps on a smartphone.
 */
export const GUIDE_VOICE_STYLE =
  'warm, patient and friendly, like a helpful young person from the village guiding an elder who is new to smartphones; '
  + 'slow, very clear and unhurried, with a short natural pause after each sentence';

/** Bump to make every clip again (for example after changing the voice model). */
export const VOICE_VERSION = 'v1';

type Texts = Record<VoiceLang, string>;

export const PROMPTS: Record<string, Texts> = {
  // Language screen. Played before any language is chosen, so each language speaks for itself.
  'lang.intro': {
    te: 'మీ భాషను ఎంచుకోండి.',
    hi: 'अपनी भाषा चुनिए।',
    kn: 'ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆ ಮಾಡಿ.',
    en: 'Choose your language.',
  },
  'lang.name': {
    en: 'English',
    te: 'తెలుగు',
    hi: 'हिन्दी',
    kn: 'ಕನ್ನಡ',
  },
  'lang.selected': {
    te: 'నమస్కారం! మీరు తెలుగు ఎంచుకున్నారు. ముందుకు వెళ్ళడానికి కింద ఉన్న బటన్ నొక్కండి.',
    hi: 'नमस्ते! आपने हिन्दी चुनी है। आगे बढ़ने के लिए नीचे का बटन दबाइए।',
    kn: 'ನಮಸ್ಕಾರ! ನೀವು ಕನ್ನಡ ಆಯ್ಕೆ ಮಾಡಿದ್ದೀರಿ. ಮುಂದುವರಿಯಲು ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ.',
    en: 'Namaste! You chose English. Tap the button below to continue.',
  },

  // Mobile number.
  'phone.prompt': {
    te: 'దయచేసి మీ మొబైల్ నంబర్ నమోదు చేయండి. మీ ఖాతాను నిర్ధారించడానికి ఈ నంబర్‌కు ఒక OTP పంపుతాము.',
    hi: 'कृपया अपना मोबाइल नंबर डालिए। आपका खाता पक्का करने के लिए हम इस नंबर पर एक OTP भेजेंगे।',
    kn: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಮೊಬೈಲ್ ನಂಬರ್ ನಮೂದಿಸಿ. ನಿಮ್ಮ ಖಾತೆಯನ್ನು ಖಚಿತಪಡಿಸಲು ಈ ನಂಬರ್‌ಗೆ ಒಂದು OTP ಕಳುಹಿಸುತ್ತೇವೆ.',
    en: 'Please enter your mobile number. We will send an OTP to this number to verify your account.',
  },
  'phone.invalid': {
    te: 'ఈ నంబర్ సరిగా లేదు. మీ పది అంకెల మొబైల్ నంబర్ నమోదు చేయండి.',
    hi: 'यह नंबर सही नहीं है। अपना दस अंकों का मोबाइल नंबर डालिए।',
    kn: 'ಈ ನಂಬರ್ ಸರಿಯಿಲ್ಲ. ನಿಮ್ಮ ಹತ್ತು ಅಂಕಿಯ ಮೊಬೈಲ್ ನಂಬರ್ ನಮೂದಿಸಿ.',
    en: 'This number is not correct. Please enter your ten-digit mobile number.',
  },

  // SMS code.
  'otp.prompt': {
    te: 'మీ మొబైల్‌కు వచ్చిన OTP నమోదు చేయండి.',
    hi: 'आपके मोबाइल पर आया OTP डालिए।',
    kn: 'ನಿಮ್ಮ ಮೊಬೈಲ್‌ಗೆ ಬಂದ OTP ನಮೂದಿಸಿ.',
    en: 'Enter the OTP sent to your mobile.',
  },
  'otp.wrong': {
    te: 'ఈ OTP తప్పు. దయచేసి మళ్ళీ ప్రయత్నించండి.',
    hi: 'यह OTP गलत है। कृपया फिर से कोशिश कीजिए।',
    kn: 'ಈ OTP ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    en: 'That OTP is not correct. Please try again.',
  },
  'otp.expired': {
    te: 'ఈ OTP గడువు ముగిసింది. దయచేసి కొత్త OTP తీసుకోండి.',
    hi: 'इस OTP का समय खत्म हो गया है। कृपया नया OTP मँगाइए।',
    kn: 'ಈ OTP ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಹೊಸ OTP ಪಡೆಯಿರಿ.',
    en: 'This OTP has expired. Please get a new OTP.',
  },
  'otp.locked': {
    te: 'చాలా సార్లు తప్పు OTP నమోదు చేశారు. దయచేసి కొత్త OTP తీసుకోండి.',
    hi: 'कई बार गलत OTP डाला गया है। कृपया नया OTP मँगाइए।',
    kn: 'ಹಲವು ಬಾರಿ ತಪ್ಪು OTP ನಮೂದಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಹೊಸ OTP ಪಡೆಯಿರಿ.',
    en: 'Too many wrong tries. Please get a new OTP.',
  },
  'otp.sms_failed': {
    te: 'SMS పంపలేకపోయాము. దయచేసి కొద్దిసేపటి తర్వాత మళ్ళీ ప్రయత్నించండి.',
    hi: 'हम SMS नहीं भेज पाए। कृपया थोड़ी देर बाद फिर कोशिश कीजिए।',
    kn: 'SMS ಕಳುಹಿಸಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    en: 'We could not send the SMS. Please try again in a little while.',
  },
  'otp.resent': {
    te: 'కొత్త OTP పంపాము.',
    hi: 'हमने नया OTP भेज दिया है।',
    kn: 'ಹೊಸ OTP ಕಳುಹಿಸಿದ್ದೇವೆ.',
    en: 'We have sent a new OTP.',
  },

  // No internet (any screen that needs the server).
  'network.offline': {
    te: 'ఇంటర్నెట్ లేదు. దయచేసి మొబైల్ డేటా ఆన్ చేసి మళ్ళీ ప్రయత్నించండి.',
    hi: 'इंटरनेट नहीं है। कृपया मोबाइल डेटा चालू करके फिर कोशिश कीजिए।',
    kn: 'ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. ದಯವಿಟ್ಟು ಮೊಬೈಲ್ ಡೇಟಾ ಆನ್ ಮಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    en: 'There is no internet. Please turn on mobile data and try again.',
  },

  // The farmer's name, by voice.
  'name.prompt': {
    te: 'మీ పేరు చెప్పండి.',
    hi: 'अपना नाम बोलिए।',
    kn: 'ನಿಮ್ಮ ಹೆಸರು ಹೇಳಿ.',
    en: 'Please say your name.',
  },
  'name.mic_needed': {
    te: 'మీ పేరు వినడానికి మైక్ అనుమతి కావాలి. మైక్ బటన్ నొక్కండి.',
    hi: 'आपका नाम सुनने के लिए माइक की अनुमति चाहिए। माइक बटन दबाइए।',
    kn: 'ನಿಮ್ಮ ಹೆಸರು ಕೇಳಲು ಮೈಕ್ ಅನುಮತಿ ಬೇಕು. ಮೈಕ್ ಬಟನ್ ಒತ್ತಿ.',
    en: 'To hear your name, the app needs the microphone. Please tap the microphone button.',
  },
  'name.not_understood': {
    te: 'క్షమించండి, సరిగా వినిపించలేదు. దయచేసి మీ పేరు మళ్ళీ చెప్పండి.',
    hi: 'माफ़ कीजिए, साफ़ सुनाई नहीं दिया। कृपया अपना नाम फिर से बोलिए।',
    kn: 'ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರನ್ನು ಮತ್ತೆ ಹೇಳಿ.',
    en: 'Sorry, I could not hear that clearly. Please say your name again.',
  },
  'name.type_prompt': {
    te: 'మీ పేరును టైప్ చేయండి.',
    hi: 'अपना नाम टाइप कीजिए।',
    kn: 'ನಿಮ್ಮ ಹೆಸರನ್ನು ಟೈಪ್ ಮಾಡಿ.',
    en: 'Please type your name.',
  },
  // Said when the personal confirmation below cannot be fetched (no internet, voice service down).
  'name.confirm_generic': {
    te: 'ఇది మీ పేరేనా?',
    hi: 'क्या यह आपका नाम है?',
    kn: 'ಇದು ನಿಮ್ಮ ಹೆಸರೇ?',
    en: 'Is this your name?',
  },
};

/** Sentences with the farmer's own words in them: voiced by the server once, then kept. */
export const TEMPLATES: Record<string, { vars: readonly string[]; text: Texts }> = {
  'name.confirm': {
    vars: ['name'],
    text: {
      te: 'మీ పేరు {name} గారేనా?',
      hi: 'क्या आपका नाम {name} है?',
      kn: 'ನಿಮ್ಮ ಹೆಸರು {name}, ಸರಿಯೇ?',
      en: 'Is your name {name}?',
    },
  },
};

/** One word of a name: letters (with their vowel signs), or an initial with a dot ("K."). */
const NAME_WORD = /^(?:\p{L}\p{M}*\.|[\p{L}\p{M}][\p{L}\p{M}'-]*)$/u;

/** Looks like a person's name: 2 to 60 characters, at most five words, no digits or sentences. */
export function isNameValue(value: string): boolean {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const text = words.join(' ');
  return text.length >= 2 && text.length <= 60 && words.length >= 1 && words.length <= 5 && words.every((w) => NAME_WORD.test(w));
}

/** The template's sentence with its values filled in; throws if a value is missing or not allowed. */
export function fillTemplate(id: string, lang: VoiceLang, vars: Record<string, unknown>): string {
  const template = TEMPLATES[id];
  if (!template) throw new Error(`Unknown voice template "${id}"`);
  let text = template.text[lang];
  for (const name of template.vars) {
    const value = typeof vars[name] === 'string' ? (vars[name] as string).trim().replace(/\s+/g, ' ') : '';
    if (!isNameValue(value)) throw new Error(`Voice template value "${name}" is missing or not allowed`);
    text = text.split(`{${name}}`).join(value);
  }
  return text;
}
