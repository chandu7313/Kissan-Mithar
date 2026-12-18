/**
 * Every sentence the app's voice guide says, in each language. This file is the one source:
 * `npm run voice:build` turns the fixed prompts into the MP3 files bundled in the app (and the
 * matching Dart text table), and the server fills in the templates (a farmer's name) on demand.
 *
 * Change a text, then run `npm run voice:build`: only clips whose words changed are made again.
 * New or changed clips are published as "pending" and farmers hear them only after a native
 * speaker approves them (docs/KISSAN_MITHAR_VOICE_ASSET_GUIDE.md).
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
  'otp.verified': {
    te: 'మీ నంబర్ నిర్ధారణ అయింది.',
    hi: 'आपका नंबर पक्का हो गया है।',
    kn: 'ನಿಮ್ಮ ನಂಬರ್ ಖಚಿತವಾಗಿದೆ.',
    en: 'Your number is verified.',
  },

  // Said after any failed step that the farmer can simply repeat.
  'common.try_again': {
    te: 'దయచేసి మళ్ళీ ప్రయత్నించండి.',
    hi: 'कृपया फिर से कोशिश कीजिए।',
    kn: 'ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    en: 'Please try again.',
  },

  // No internet (any screen that needs the server).
  'network.offline': {
    te: 'ఇంటర్నెట్ కనెక్షన్ లేదు. దయచేసి మొబైల్ డేటా లేదా Wi-Fi ఆన్ చేయండి.',
    hi: 'इंटरनेट कनेक्शन उपलब्ध नहीं है। कृपया मोबाइल डेटा या Wi-Fi चालू करें।',
    kn: 'ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಮೊಬೈಲ್ ಡೇಟಾ ಅಥವಾ Wi-Fi ಆನ್ ಮಾಡಿ.',
    en: 'No internet connection. Please turn on mobile data or Wi-Fi.',
  },
  'network.retry': {
    te: 'ఇంటర్నెట్ వచ్చాక మళ్ళీ ప్రయత్నించండి బటన్ నొక్కండి.',
    hi: 'इंटरनेट आने के बाद फिर से कोशिश करें बटन दबाइए।',
    kn: 'ಇಂಟರ್ನೆಟ್ ಬಂದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಬಟನ್ ಒತ್ತಿ.',
    en: 'When the internet is back, tap the Try again button.',
  },

  // The farmer's name, by voice.
  'name.prompt': {
    te: 'మీ పేరు చెప్పండి.',
    hi: 'अपना नाम बोलिए।',
    kn: 'ನಿಮ್ಮ ಹೆಸರು ಹೇಳಿ.',
    en: 'Please say your name.',
  },
  // Shown while recording; not played then (the microphone would hear it). Kept for screens
  // that announce the recording before it starts.
  'name.listening': {
    te: 'వింటున్నాను.',
    hi: 'सुन रहे हैं।',
    kn: 'ಕೇಳುತ್ತಿದ್ದೇನೆ.',
    en: 'Listening.',
  },
  'name.processing': {
    te: 'ఒక్క క్షణం, మీ పేరు అర్థం చేసుకుంటున్నాను.',
    hi: 'एक पल रुकिए, आपका नाम समझ रहे हैं।',
    kn: 'ಒಂದು ಕ್ಷಣ, ನಿಮ್ಮ ಹೆಸರನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇನೆ.',
    en: 'One moment, understanding your name.',
  },
  'name.again': {
    te: 'దయచేసి మీ పేరు మళ్ళీ చెప్పండి.',
    hi: 'कृपया अपना नाम फिर से बोलिए।',
    kn: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರನ್ನು ಮತ್ತೆ ಹೇಳಿ.',
    en: 'Please say your name again.',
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
  'name.confirmed': {
    te: 'ధన్యవాదాలు. మీ పేరు నమోదు అయింది.',
    hi: 'धन्यवाद। आपका नाम दर्ज हो गया है।',
    kn: 'ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ಹೆಸರು ದಾಖಲಾಗಿದೆ.',
    en: 'Thank you. Your name is saved.',
  },

  // Location (the step after the name).
  'location.why': {
    te: 'మీ గ్రామానికి సరిపోయే సేవలు, వాతావరణం చూపించడానికి మీ ఫోన్ లొకేషన్ అవసరం. ఆకుపచ్చ బటన్ నొక్కండి.',
    hi: 'आपके गाँव के लिए सेवाएँ और मौसम दिखाने के लिए आपके फ़ोन की लोकेशन चाहिए। हरा बटन दबाइए।',
    kn: 'ನಿಮ್ಮ ಗ್ರಾಮಕ್ಕೆ ಸೇವೆಗಳು ಮತ್ತು ಹವಾಮಾನ ತೋರಿಸಲು ನಿಮ್ಮ ಫೋನ್ ಸ್ಥಳ ಬೇಕು. ಹಸಿರು ಬಟನ್ ಒತ್ತಿ.',
    en: "To show services and weather for your village, we need your phone's location. Tap the green button.",
  },
  'location.confirm_village': {
    te: 'ఇది మీ గ్రామమేనా?',
    hi: 'क्या यह आपका गाँव है?',
    kn: 'ಇದು ನಿಮ್ಮ ಗ್ರಾಮವೇ?',
    en: 'Is this your village?',
  },
  'location.pick': {
    te: 'మీ మండలాన్ని, తర్వాత మీ గ్రామాన్ని ఎంచుకోండి.',
    hi: 'अपना मंडल चुनिए, फिर अपना गाँव।',
    kn: 'ನಿಮ್ಮ ಮಂಡಲ ಆಯ್ಕೆ ಮಾಡಿ, ನಂತರ ನಿಮ್ಮ ಗ್ರಾಮ.',
    en: 'Choose your mandal, then your village.',
  },
  'location.outside': {
    te: 'కిసాన్ మిథార్ సేవలు మీ ప్రాంతంలో ఇంకా అందుబాటులో లేవు. అయినా మీరు యాప్ వాడుకోవచ్చు.',
    hi: 'किसान मिथार की सेवाएँ अभी आपके क्षेत्र में उपलब्ध नहीं हैं। फिर भी आप ऐप इस्तेमाल कर सकते हैं।',
    kn: 'ಕಿಸಾನ್ ಮಿಥಾರ್ ಸೇವೆಗಳು ನಿಮ್ಮ ಪ್ರದೇಶದಲ್ಲಿ ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ. ಆದರೂ ನೀವು ಆ್ಯಪ್ ಬಳಸಬಹುದು.',
    en: 'Kissan Mithar services are not available in your area yet. You can still use the app.',
  },
  'location.gps_off': {
    te: 'దయచేసి మీ ఫోన్‌లో లొకేషన్ ఆన్ చేసి, మళ్ళీ ప్రయత్నించండి.',
    hi: 'कृपया अपने फ़ोन में लोकेशन चालू करें, फिर दोबारा कोशिश करें।',
    kn: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಫೋನ್‌ನಲ್ಲಿ ಸ್ಥಳ ಆನ್ ಮಾಡಿ, ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    en: 'Please turn on location in your phone, then try again.',
  },
  'location.detecting': {
    te: 'మీ ప్రాంతాన్ని గుర్తిస్తున్నాము.',
    hi: 'आपकी जगह का पता लगा रहे हैं।',
    kn: 'ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಪತ್ತೆ ಮಾಡುತ್ತಿದ್ದೇವೆ.',
    en: 'Finding your location.',
  },
  'location.allow': {
    te: 'మీ గ్రామాన్ని తెలుసుకోవడానికి లొకేషన్ అనుమతి ఇవ్వండి.',
    hi: 'आपका गाँव जानने के लिए लोकेशन की अनुमति दीजिए।',
    kn: 'ನಿಮ್ಮ ಗ್ರಾಮವನ್ನು ತಿಳಿಯಲು ಲೊಕೇಶನ್ ಅನುಮತಿ ನೀಡಿ.',
    en: 'Please allow location access so we can find your village.',
  },
  'location.found': {
    te: 'మీ ప్రాంతాన్ని గుర్తించాము.',
    hi: 'आपकी जगह मिल गई है।',
    kn: 'ನಿಮ್ಮ ಸ್ಥಳ ಸಿಕ್ಕಿದೆ.',
    en: 'We found your area.',
  },
  'location.confirm_generic': {
    te: 'ఇది మీ ప్రాంతమేనా?',
    hi: 'क्या यह आपकी जगह है?',
    kn: 'ಇದು ನಿಮ್ಮ ಸ್ಥಳವೇ?',
    en: 'Is this your location?',
  },
  'location.retry': {
    te: 'మీ ప్రాంతం దొరకలేదు. దయచేసి మళ్ళీ ప్రయత్నించండి.',
    hi: 'आपकी जगह नहीं मिली। कृपया फिर से कोशिश कीजिए।',
    kn: 'ನಿಮ್ಮ ಸ್ಥಳ ಸಿಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    en: 'We could not find your location. Please try again.',
  },

  // Home.
  // The personal greeting is this lead-in, then the farmer's name (template home.greeting_name).
  'home.welcome_lead': {
    te: 'కిసాన్ మిథార్‌కు స్వాగతం,',
    hi: 'किसान मिथार में आपका स्वागत है,',
    kn: 'ಕಿಸಾನ್ ಮಿಥಾರ್‌ಗೆ ಸ್ವಾಗತ,',
    en: 'Welcome to Kissan Mithar,',
  },
  // Said instead when the name cannot be spoken reliably (the name is shown on screen).
  'home.welcome': {
    te: 'కిసాన్ మిథార్‌కు స్వాగతం!',
    hi: 'किसान मिथार में आपका स्वागत है!',
    kn: 'ಕಿಸಾನ್ ಮಿಥಾರ್‌ಗೆ ಸ್ವಾಗತ!',
    en: 'Welcome to Kissan Mithar!',
  },
  'home.help': {
    te: 'ఏదైనా సహాయం కావాలంటే, మైక్ బటన్ నొక్కి మీ ప్రశ్న అడగండి.',
    hi: 'कोई भी मदद चाहिए तो माइक बटन दबाकर अपना सवाल पूछिए।',
    kn: 'ಯಾವುದೇ ಸಹಾಯ ಬೇಕಿದ್ದರೆ, ಮೈಕ್ ಬಟನ್ ಒತ್ತಿ ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಕೇಳಿ.',
    en: 'If you need any help, tap the microphone button and ask your question.',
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
  // The name part of the home greeting, said after 'home.welcome_lead'. Made once per farmer
  // and kept privately (see greeting.ts), not through the shared clip store.
  'home.greeting_name': {
    vars: ['name'],
    text: {
      te: '{name} గారు!',
      hi: '{name} जी!',
      kn: '{name} ಅವರೇ!',
      en: '{name}!',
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
