import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/foundation.dart' show ValueNotifier;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../domain/models/ai_state.dart';
import '../../domain/models/ai_message.dart';
import '../../data/services/voice_providers.dart';
import '../../data/services/live_ai_orchestrator.dart';
import '../../data/services/voice_metrics.dart';
import '../../../../core/network/connection_status.dart';
import '../../domain/services/voice_service_interface.dart';
import '../../../../core/localization/app_language.dart';

class AIAssistantStateData {
  final AIAssistantState state;
  final List<AIMessage> messages;
  final String? partialTranscript;

  AIAssistantStateData({
    required this.state,
    required this.messages,
    this.partialTranscript,
  });

  AIAssistantStateData copyWith({
    AIAssistantState? state,
    List<AIMessage>? messages,
    String? partialTranscript,
  }) {
    return AIAssistantStateData(
      state: state ?? this.state,
      messages: messages ?? this.messages,
      partialTranscript:
          partialTranscript, // We want to be able to set it to null sometimes
    );
  }
}

/// The few sentences KM 360 says on the phone itself (everything else comes from the server).
const Map<String, Map<AppLanguage, String>> _aiText = {
  'greeting': {
    AppLanguage.english:
        'Namaste! I am KM 360, your farming friend. Ask me anything about your crop, in your own language. You can talk, type, or send a leaf photo.',
    AppLanguage.telugu:
        'నమస్కారం అండి! నేను KM 360, మీ వ్యవసాయ మిత్రుడిని. మీ పంట గురించి మీ భాషలోనే ఏదైనా అడగండి. మాట్లాడవచ్చు, టైప్ చేయవచ్చు, లేదా ఆకు ఫోటో పంపవచ్చు.',
    AppLanguage.hindi:
        'नमस्ते जी! मैं KM 360 हूँ, आपका खेती का साथी। अपनी फसल के बारे में अपनी भाषा में कुछ भी पूछिए। आप बोल सकते हैं, लिख सकते हैं, या पत्ती की फ़ोटो भेज सकते हैं।',
    AppLanguage.kannada:
        'ನಮಸ್ಕಾರ! ನಾನು KM 360, ನಿಮ್ಮ ಕೃಷಿ ಗೆಳೆಯ. ನಿಮ್ಮ ಬೆಳೆಯ ಬಗ್ಗೆ ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲೇ ಏನಾದರೂ ಕೇಳಿ. ಮಾತನಾಡಬಹುದು, ಟೈಪ್ ಮಾಡಬಹುದು, ಅಥವಾ ಎಲೆಯ ಫೋಟೋ ಕಳುಹಿಸಬಹುದು.',
  },
  'offline': {
    AppLanguage.english:
        'I could not reach KM 360. Please check your internet connection and try again.',
    AppLanguage.telugu:
        'KM 360 కి కనెక్ట్ కాలేకపోయాను. మీ ఇంటర్నెట్ చూసి మళ్ళీ ప్రయత్నించండి.',
    AppLanguage.hindi:
        'KM 360 से जुड़ नहीं पाया। कृपया इंटरनेट जाँचें और फिर से कोशिश करें।',
    AppLanguage.kannada:
        'KM 360 ಗೆ ಸಂಪರ್ಕಿಸಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಇಂಟರ್ನೆಟ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  'voiceUnavailable': {
    AppLanguage.english:
        'Please allow the microphone for Kissan Mithar to talk with KM 360, or type your question.',
    AppLanguage.telugu:
        'KM 360 తో మాట్లాడటానికి మైక్రోఫోన్ అనుమతి ఇవ్వండి, లేదా మీ ప్రశ్న టైప్ చేయండి.',
    AppLanguage.hindi:
        'KM 360 से बात करने के लिए माइक्रोफ़ोन की अनुमति दीजिए, या अपना सवाल लिखिए।',
    AppLanguage.kannada:
        'KM 360 ಜೊತೆ ಮಾತನಾಡಲು ಮೈಕ್ರೋಫೋನ್ ಅನುಮತಿ ನೀಡಿ, ಅಥವಾ ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಟೈಪ್ ಮಾಡಿ.',
  },
  'notHeard': {
    AppLanguage.english:
        'I could not hear you clearly. Please tap the mic and speak again.',
    AppLanguage.telugu:
        'మీ మాట సరిగ్గా వినిపించలేదు. మైక్ నొక్కి మళ్ళీ మాట్లాడండి.',
    AppLanguage.hindi:
        'आपकी आवाज़ साफ़ सुनाई नहीं दी। माइक दबाकर फिर से बोलिए।',
    AppLanguage.kannada:
        'ನಿಮ್ಮ ಮಾತು ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮೈಕ್ ಒತ್ತಿ ಮತ್ತೆ ಮಾತನಾಡಿ.',
  },
  'voiceFailed': {
    AppLanguage.english:
        'I cannot listen to voice right now. Please type your question.',
    AppLanguage.telugu:
        'ఇప్పుడు వాయిస్ వినలేకపోతున్నాను. దయచేసి మీ ప్రశ్న టైప్ చేయండి.',
    AppLanguage.hindi: 'अभी आवाज़ नहीं सुन पा रहा हूँ। कृपया अपना सवाल लिखिए।',
    AppLanguage.kannada:
        'ಈಗ ಧ್ವನಿ ಕೇಳಲು ಆಗುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಟೈಪ್ ಮಾಡಿ.',
  },
  'photoMessage': {
    AppLanguage.english: 'Please check this photo of my crop.',
    AppLanguage.telugu: 'దయచేసి నా పంట ఈ ఫోటో చూడండి.',
    AppLanguage.hindi: 'कृपया मेरी फसल की यह फोटो देखिए।',
    AppLanguage.kannada: 'ದಯವಿಟ್ಟು ನನ್ನ ಬೆಳೆಯ ಈ ಫೋಟೋ ನೋಡಿ.',
  },
  'typeHint': {
    AppLanguage.english: 'Ask anything about farming…',
    AppLanguage.telugu: 'వ్యవసాయం గురించి ఏదైనా అడగండి…',
    AppLanguage.hindi: 'खेती के बारे में कुछ भी पूछिए…',
    AppLanguage.kannada: 'ಕೃಷಿ ಬಗ್ಗೆ ಏನಾದರೂ ಕೇಳಿ…',
  },
  // Screen labels.
  'kmSubtitle': {
    AppLanguage.english: 'AI Farming Assistant',
    AppLanguage.telugu: 'AI వ్యవసాయ సహాయకుడు',
    AppLanguage.hindi: 'AI खेती सहायक',
    AppLanguage.kannada: 'AI ಕೃಷಿ ಸಹಾಯಕ',
  },
  'today': {
    AppLanguage.english: 'Today',
    AppLanguage.telugu: 'ఈరోజు',
    AppLanguage.hindi: 'आज',
    AppLanguage.kannada: 'ಇಂದು',
  },
  'yesterday': {
    AppLanguage.english: 'Yesterday',
    AppLanguage.telugu: 'నిన్న',
    AppLanguage.hindi: 'कल',
    AppLanguage.kannada: 'ನಿನ್ನೆ',
  },
  'analysisResult': {
    AppLanguage.english: 'Analysis result',
    AppLanguage.telugu: 'విశ్లేషణ ఫలితం',
    AppLanguage.hindi: 'जाँच का नतीजा',
    AppLanguage.kannada: 'ವಿಶ್ಲೇಷಣೆಯ ಫಲಿತಾಂಶ',
  },
  'askAbout': {
    AppLanguage.english: 'Ask me about',
    AppLanguage.telugu: 'వీటి గురించి అడగండి',
    AppLanguage.hindi: 'इनके बारे में पूछिए',
    AppLanguage.kannada: 'ಇವುಗಳ ಬಗ್ಗೆ ಕೇಳಿ',
  },
  'lblType': {
    AppLanguage.english: 'Type',
    AppLanguage.telugu: 'టైప్',
    AppLanguage.hindi: 'लिखें',
    AppLanguage.kannada: 'ಟೈಪ್',
  },
  'lblPhoto': {
    AppLanguage.english: 'Photo',
    AppLanguage.telugu: 'ఫోటో',
    AppLanguage.hindi: 'फ़ोटो',
    AppLanguage.kannada: 'ಫೋಟೋ',
  },
  'lblSpeak': {
    AppLanguage.english: 'Speak',
    AppLanguage.telugu: 'మాట్లాడండి',
    AppLanguage.hindi: 'बोलिए',
    AppLanguage.kannada: 'ಮಾತನಾಡಿ',
  },
  'lblStop': {
    AppLanguage.english: 'Stop',
    AppLanguage.telugu: 'ఆపండి',
    AppLanguage.hindi: 'रोकें',
    AppLanguage.kannada: 'ನಿಲ್ಲಿಸಿ',
  },
  'hearAgain': {
    AppLanguage.english: 'Hear again',
    AppLanguage.telugu: 'మళ్ళీ వినండి',
    AppLanguage.hindi: 'फिर से सुनें',
    AppLanguage.kannada: 'ಮತ್ತೆ ಕೇಳಿ',
  },
  'askDiseaseHint': {
    AppLanguage.english: 'Send a leaf photo',
    AppLanguage.telugu: 'ఆకు ఫోటో పంపండి',
    AppLanguage.hindi: 'पत्ते की फोटो भेजें',
    AppLanguage.kannada: 'ಎಲೆಯ ಫೋಟೋ ಕಳುಹಿಸಿ',
  },
  'statusIdle': {
    AppLanguage.english: 'Tap the mic and speak, or type',
    AppLanguage.telugu: 'మైక్ నొక్కి మాట్లాడండి, లేదా టైప్ చేయండి',
    AppLanguage.hindi: 'माइक दबाकर बोलिए, या लिखिए',
    AppLanguage.kannada: 'ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ',
  },
  'statusListening': {
    AppLanguage.english: 'Listening… speak now',
    AppLanguage.telugu: 'వింటున్నాను… మాట్లాడండి',
    AppLanguage.hindi: 'सुन रहा हूँ… बोलिए',
    AppLanguage.kannada: 'ಕೇಳುತ್ತಿದ್ದೇನೆ… ಮಾತನಾಡಿ',
  },
  'statusUnderstanding': {
    AppLanguage.english: 'Understanding what you said…',
    AppLanguage.telugu: 'మీరు చెప్పింది అర్థం చేసుకుంటున్నాను…',
    AppLanguage.hindi: 'आपकी बात समझ रहा हूँ…',
    AppLanguage.kannada: 'ನೀವು ಹೇಳಿದ್ದನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇನೆ…',
  },
  'statusThinking': {
    AppLanguage.english: 'KM 360 is thinking…',
    AppLanguage.telugu: 'KM 360 ఆలోచిస్తోంది…',
    AppLanguage.hindi: 'KM 360 सोच रहा है…',
    AppLanguage.kannada: 'KM 360 ಯೋಚಿಸುತ್ತಿದೆ…',
  },
  'statusSpeaking': {
    AppLanguage.english: 'Speaking… tap to stop',
    AppLanguage.telugu: 'మాట్లాడుతున్నాను… ఆపడానికి నొక్కండి',
    AppLanguage.hindi: 'बोल रहा हूँ… रोकने के लिए दबाइए',
    AppLanguage.kannada: 'ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ… ನಿಲ್ಲಿಸಲು ಒತ್ತಿ',
  },
  'statusStopped': {
    AppLanguage.english: 'Stopped. Tap the mic to talk',
    AppLanguage.telugu: 'ఆపాను. మాట్లాడటానికి మైక్ నొక్కండి',
    AppLanguage.hindi: 'रोक दिया। बोलने के लिए माइक दबाइए',
    AppLanguage.kannada: 'ನಿಲ್ಲಿಸಿದೆ. ಮಾತನಾಡಲು ಮೈಕ್ ಒತ್ತಿ',
  },
  'statusOffline': {
    AppLanguage.english: 'No internet',
    AppLanguage.telugu: 'ఇంటర్నెట్ లేదు',
    AppLanguage.hindi: 'इंटरनेट नहीं है',
    AppLanguage.kannada: 'ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ',
  },
  'camera': {
    AppLanguage.english: 'Camera',
    AppLanguage.telugu: 'కెమెరా',
    AppLanguage.hindi: 'कैमरा',
    AppLanguage.kannada: 'ಕ್ಯಾಮೆರಾ',
  },
  'gallery': {
    AppLanguage.english: 'Gallery',
    AppLanguage.telugu: 'గ్యాలరీ',
    AppLanguage.hindi: 'गैलरी',
    AppLanguage.kannada: 'ಗ್ಯಾಲರಿ',
  },
  // Shortcut tiles: label, and the question each asks (in the farmer's language, so the answer is too).
  'tileCrop': {
    AppLanguage.english: 'Crop',
    AppLanguage.telugu: 'పంట',
    AppLanguage.hindi: 'फसल',
    AppLanguage.kannada: 'ಬೆಳೆ',
  },
  'tileDisease': {
    AppLanguage.english: 'Disease',
    AppLanguage.telugu: 'తెగులు',
    AppLanguage.hindi: 'रोग',
    AppLanguage.kannada: 'ರೋಗ',
  },
  'tileFertilizer': {
    AppLanguage.english: 'Fertilizer',
    AppLanguage.telugu: 'ఎరువు',
    AppLanguage.hindi: 'खाद',
    AppLanguage.kannada: 'ಗೊಬ್ಬರ',
  },
  'tileSoil': {
    AppLanguage.english: 'Soil',
    AppLanguage.telugu: 'మట్టి',
    AppLanguage.hindi: 'मिट्टी',
    AppLanguage.kannada: 'ಮಣ್ಣು',
  },
  'tileWater': {
    AppLanguage.english: 'Water',
    AppLanguage.telugu: 'నీరు',
    AppLanguage.hindi: 'पानी',
    AppLanguage.kannada: 'ನೀರು',
  },
  'tileYield': {
    AppLanguage.english: 'Yield',
    AppLanguage.telugu: 'దిగుబడి',
    AppLanguage.hindi: 'पैदावार',
    AppLanguage.kannada: 'ಇಳುವರಿ',
  },
  'tileWeather': {
    AppLanguage.english: 'Weather',
    AppLanguage.telugu: 'వాతావరణం',
    AppLanguage.hindi: 'मौसम',
    AppLanguage.kannada: 'ಹವಾಮಾನ',
  },
  'tileMandi': {
    AppLanguage.english: 'Mandi price',
    AppLanguage.telugu: 'మార్కెట్ ధర',
    AppLanguage.hindi: 'मंडी भाव',
    AppLanguage.kannada: 'ಮಾರುಕಟ್ಟೆ ಬೆಲೆ',
  },
  'askCrop': {
    AppLanguage.english: 'Which crop should I grow?',
    AppLanguage.telugu: 'నేను ఏ పంట వేయాలి?',
    AppLanguage.hindi: 'मुझे कौन सी फसल उगानी चाहिए?',
    AppLanguage.kannada: 'ನಾನು ಯಾವ ಬೆಳೆ ಬೆಳೆಯಬೇಕು?',
  },
  'askFertilizer': {
    AppLanguage.english: 'Which fertilizer should I use for my crop?',
    AppLanguage.telugu: 'నా పంటకు ఏ ఎరువు వేయాలి?',
    AppLanguage.hindi: 'मेरी फसल में कौन सी खाद डालूँ?',
    AppLanguage.kannada: 'ನನ್ನ ಬೆಳೆಗೆ ಯಾವ ಗೊಬ್ಬರ ಹಾಕಬೇಕು?',
  },
  'askSoil': {
    AppLanguage.english: 'Please analyse my soil test report',
    AppLanguage.telugu: 'నా మట్టి పరీక్ష రిపోర్ట్ చూసి చెప్పండి',
    AppLanguage.hindi: 'मेरी मिट्टी जाँच रिपोर्ट देखकर बताइए',
    AppLanguage.kannada: 'ನನ್ನ ಮಣ್ಣು ಪರೀಕ್ಷೆ ವರದಿ ನೋಡಿ ಹೇಳಿ',
  },
  'askWater': {
    AppLanguage.english: 'When should I water my crop?',
    AppLanguage.telugu: 'నా పంటకు ఎప్పుడు నీళ్ళు పెట్టాలి?',
    AppLanguage.hindi: 'मेरी फसल को पानी कब दूँ?',
    AppLanguage.kannada: 'ನನ್ನ ಬೆಳೆಗೆ ಯಾವಾಗ ನೀರು ಹಾಯಿಸಬೇಕು?',
  },
  'askYield': {
    AppLanguage.english: 'How much yield will I get?',
    AppLanguage.telugu: 'నాకు ఎంత దిగుబడి వస్తుంది?',
    AppLanguage.hindi: 'मुझे कितनी पैदावार मिलेगी?',
    AppLanguage.kannada: 'ನನಗೆ ಎಷ್ಟು ಇಳುವರಿ ಬರುತ್ತದೆ?',
  },
  'askWeather': {
    AppLanguage.english: 'What is the weather today?',
    AppLanguage.telugu: 'ఈరోజు వాతావరణం ఎలా ఉంది?',
    AppLanguage.hindi: 'आज मौसम कैसा है?',
    AppLanguage.kannada: 'ಇಂದು ಹವಾಮಾನ ಹೇಗಿದೆ?',
  },
  'askMandi': {
    AppLanguage.english: 'What is the mandi price today?',
    AppLanguage.telugu: 'ఈరోజు మార్కెట్ ధర ఎంత?',
    AppLanguage.hindi: 'आज मंडी भाव क्या है?',
    AppLanguage.kannada: 'ಇಂದಿನ ಮಾರುಕಟ್ಟೆ ಬೆಲೆ ಎಷ್ಟು?',
  },
  // Request cards: titles, labels, buttons, and what KM 360 says about them.
  'svc_LABOUR': {
    AppLanguage.english: 'Farm workers request',
    AppLanguage.telugu: 'కూలీల కోసం అభ్యర్థన',
    AppLanguage.hindi: 'मज़दूरों का अनुरोध',
    AppLanguage.kannada: 'ಕೂಲಿಕಾರರ ವಿನಂತಿ',
  },
  'svc_EXPERT_CALL': {
    AppLanguage.english: 'Call with an expert',
    AppLanguage.telugu: 'నిపుణుడితో ఫోన్ మాట',
    AppLanguage.hindi: 'विशेषज्ञ से बात',
    AppLanguage.kannada: 'ತಜ್ಞರೊಂದಿಗೆ ಕರೆ',
  },
  'svc_DISEASE_HELP': {
    AppLanguage.english: 'Disease help from experts',
    AppLanguage.telugu: 'తెగులుకు నిపుణుల సహాయం',
    AppLanguage.hindi: 'रोग के लिए विशेषज्ञ सहायता',
    AppLanguage.kannada: 'ರೋಗಕ್ಕೆ ತಜ್ಞರ ಸಹಾಯ',
  },
  'svc_FERTILIZER_PLAN': {
    AppLanguage.english: 'Fertilizer plan from experts',
    AppLanguage.telugu: 'నిపుణుల ఎరువుల ప్రణాళిక',
    AppLanguage.hindi: 'विशेषज्ञ की खाद योजना',
    AppLanguage.kannada: 'ತಜ್ಞರ ಗೊಬ್ಬರ ಯೋಜನೆ',
  },
  'svc_SELL_CROP': {
    AppLanguage.english: 'Sell my crop',
    AppLanguage.telugu: 'నా పంట అమ్మకం',
    AppLanguage.hindi: 'मेरी फसल बेचें',
    AppLanguage.kannada: 'ನನ್ನ ಬೆಳೆ ಮಾರಾಟ',
  },
  'svc_MACHINERY': {
    AppLanguage.english: 'Farm machinery',
    AppLanguage.telugu: 'వ్యవసాయ యంత్రాలు',
    AppLanguage.hindi: 'कृषि मशीनें',
    AppLanguage.kannada: 'ಕೃಷಿ ಯಂತ್ರಗಳು',
  },
  'svc_APP_SECTION': {
    AppLanguage.english: 'Open in the app',
    AppLanguage.telugu: 'యాప్‌లో తెరవండి',
    AppLanguage.hindi: 'ऐप में खोलें',
    AppLanguage.kannada: 'ಆ್ಯಪ್‌ನಲ್ಲಿ ತೆರೆಯಿರಿ',
  },
  'd_task': {
    AppLanguage.english: 'Work',
    AppLanguage.telugu: 'పని',
    AppLanguage.hindi: 'काम',
    AppLanguage.kannada: 'ಕೆಲಸ',
  },
  'd_workers': {
    AppLanguage.english: 'Workers',
    AppLanguage.telugu: 'కూలీలు',
    AppLanguage.hindi: 'मज़दूर',
    AppLanguage.kannada: 'ಕೂಲಿಕಾರರು',
  },
  'd_startDate': {
    AppLanguage.english: 'From',
    AppLanguage.telugu: 'ఎప్పటి నుండి',
    AppLanguage.hindi: 'कब से',
    AppLanguage.kannada: 'ಯಾವಾಗಿನಿಂದ',
  },
  'd_days': {
    AppLanguage.english: 'Days',
    AppLanguage.telugu: 'రోజులు',
    AppLanguage.hindi: 'दिन',
    AppLanguage.kannada: 'ದಿನಗಳು',
  },
  'd_crop': {
    AppLanguage.english: 'Crop',
    AppLanguage.telugu: 'పంట',
    AppLanguage.hindi: 'फसल',
    AppLanguage.kannada: 'ಬೆಳೆ',
  },
  'd_acres': {
    AppLanguage.english: 'Acres',
    AppLanguage.telugu: 'ఎకరాలు',
    AppLanguage.hindi: 'एकड़',
    AppLanguage.kannada: 'ಎಕರೆ',
  },
  'd_place': {
    AppLanguage.english: 'Place',
    AppLanguage.telugu: 'ఊరు',
    AppLanguage.hindi: 'जगह',
    AppLanguage.kannada: 'ಊರು',
  },
  'd_topic': {
    AppLanguage.english: 'About',
    AppLanguage.telugu: 'విషయం',
    AppLanguage.hindi: 'विषय',
    AppLanguage.kannada: 'ವಿಷಯ',
  },
  'd_when': {
    AppLanguage.english: 'When',
    AppLanguage.telugu: 'ఎప్పుడు',
    AppLanguage.hindi: 'कब',
    AppLanguage.kannada: 'ಯಾವಾಗ',
  },
  'd_mode': {
    AppLanguage.english: 'How',
    AppLanguage.telugu: 'ఎలా',
    AppLanguage.hindi: 'कैसे',
    AppLanguage.kannada: 'ಹೇಗೆ',
  },
  'd_problem': {
    AppLanguage.english: 'Problem',
    AppLanguage.telugu: 'సమస్య',
    AppLanguage.hindi: 'समस्या',
    AppLanguage.kannada: 'ಸಮಸ್ಯೆ',
  },
  'd_part': {
    AppLanguage.english: 'Part of plant',
    AppLanguage.telugu: 'మొక్క భాగం',
    AppLanguage.hindi: 'पौधे का हिस्सा',
    AppLanguage.kannada: 'ಗಿಡದ ಭಾಗ',
  },
  'd_cropAge': {
    AppLanguage.english: 'Crop age',
    AppLanguage.telugu: 'పంట వయస్సు',
    AppLanguage.hindi: 'फसल की उम्र',
    AppLanguage.kannada: 'ಬೆಳೆಯ ವಯಸ್ಸು',
  },
  'd_quantity': {
    AppLanguage.english: 'Quantity',
    AppLanguage.telugu: 'పరిమాణం',
    AppLanguage.hindi: 'मात्रा',
    AppLanguage.kannada: 'ಪ್ರಮಾಣ',
  },
  'd_price': {
    AppLanguage.english: 'Price',
    AppLanguage.telugu: 'ధర',
    AppLanguage.hindi: 'दाम',
    AppLanguage.kannada: 'ಬೆಲೆ',
  },
  'v_PLOUGHING': {
    AppLanguage.english: 'Ploughing',
    AppLanguage.telugu: 'దుక్కి దున్నడం',
    AppLanguage.hindi: 'जुताई',
    AppLanguage.kannada: 'ಉಳುಮೆ',
  },
  'v_SOWING': {
    AppLanguage.english: 'Sowing',
    AppLanguage.telugu: 'విత్తడం',
    AppLanguage.hindi: 'बुवाई',
    AppLanguage.kannada: 'ಬಿತ್ತನೆ',
  },
  'v_TRANSPLANTING': {
    AppLanguage.english: 'Transplanting',
    AppLanguage.telugu: 'నాట్లు',
    AppLanguage.hindi: 'रोपाई',
    AppLanguage.kannada: 'ನಾಟಿ',
  },
  'v_WEEDING': {
    AppLanguage.english: 'Weeding',
    AppLanguage.telugu: 'కలుపు తీయడం',
    AppLanguage.hindi: 'निराई',
    AppLanguage.kannada: 'ಕಳೆ ತೆಗೆಯುವುದು',
  },
  'v_SPRAYING': {
    AppLanguage.english: 'Spraying',
    AppLanguage.telugu: 'పిచికారీ',
    AppLanguage.hindi: 'छिड़काव',
    AppLanguage.kannada: 'ಸಿಂಪಡಣೆ',
  },
  'v_HARVESTING': {
    AppLanguage.english: 'Harvesting',
    AppLanguage.telugu: 'కోత',
    AppLanguage.hindi: 'कटाई',
    AppLanguage.kannada: 'ಕೊಯ್ಲು',
  },
  'v_IRRIGATION': {
    AppLanguage.english: 'Watering',
    AppLanguage.telugu: 'నీటి తడులు',
    AppLanguage.hindi: 'सिंचाई',
    AppLanguage.kannada: 'ನೀರಾವರಿ',
  },
  'v_PRUNING': {
    AppLanguage.english: 'Pruning',
    AppLanguage.telugu: 'కొమ్మలు కత్తిరించడం',
    AppLanguage.hindi: 'छंटाई',
    AppLanguage.kannada: 'ಸವರುವಿಕೆ',
  },
  'v_LOADING_UNLOADING': {
    AppLanguage.english: 'Loading / unloading',
    AppLanguage.telugu: 'ఎక్కించడం / దించడం',
    AppLanguage.hindi: 'लादना / उतारना',
    AppLanguage.kannada: 'ಹೇರುವುದು / ಇಳಿಸುವುದು',
  },
  'v_FENCING': {
    AppLanguage.english: 'Fencing',
    AppLanguage.telugu: 'కంచె వేయడం',
    AppLanguage.hindi: 'बाड़ लगाना',
    AppLanguage.kannada: 'ಬೇಲಿ ಹಾಕುವುದು',
  },
  'v_OTHER': {
    AppLanguage.english: 'Other work',
    AppLanguage.telugu: 'ఇతర పని',
    AppLanguage.hindi: 'अन्य काम',
    AppLanguage.kannada: 'ಇತರ ಕೆಲಸ',
  },
  'v_VOICE': {
    AppLanguage.english: 'Phone call',
    AppLanguage.telugu: 'ఫోన్ కాల్',
    AppLanguage.hindi: 'फ़ोन कॉल',
    AppLanguage.kannada: 'ಫೋನ್ ಕರೆ',
  },
  'v_VIDEO': {
    AppLanguage.english: 'Video call',
    AppLanguage.telugu: 'వీడియో కాల్',
    AppLanguage.hindi: 'वीडियो कॉल',
    AppLanguage.kannada: 'ವೀಡಿಯೊ ಕರೆ',
  },
  'v_CHAT': {
    AppLanguage.english: 'Chat',
    AppLanguage.telugu: 'చాట్',
    AppLanguage.hindi: 'चैट',
    AppLanguage.kannada: 'ಚಾಟ್',
  },
  'btnConfirm': {
    AppLanguage.english: 'Confirm and send',
    AppLanguage.telugu: 'నిర్ధారించి పంపండి',
    AppLanguage.hindi: 'पक्का करें और भेजें',
    AppLanguage.kannada: 'ಖಚಿತಪಡಿಸಿ ಕಳುಹಿಸಿ',
  },
  'btnChange': {
    AppLanguage.english: 'Change',
    AppLanguage.telugu: 'మార్చండి',
    AppLanguage.hindi: 'बदलें',
    AppLanguage.kannada: 'ಬದಲಿಸಿ',
  },
  'btnOpen': {
    AppLanguage.english: 'Open',
    AppLanguage.telugu: 'తెరవండి',
    AppLanguage.hindi: 'खोलें',
    AppLanguage.kannada: 'ತೆರೆಯಿರಿ',
  },
  'stSending': {
    AppLanguage.english: 'Sending…',
    AppLanguage.telugu: 'పంపుతున్నాను…',
    AppLanguage.hindi: 'भेज रहा हूँ…',
    AppLanguage.kannada: 'ಕಳುಹಿಸುತ್ತಿದ್ದೇನೆ…',
  },
  'stSent': {
    AppLanguage.english: 'Sent',
    AppLanguage.telugu: 'పంపబడింది',
    AppLanguage.hindi: 'भेज दिया',
    AppLanguage.kannada: 'ಕಳುಹಿಸಲಾಗಿದೆ',
  },
  'stFailed': {
    AppLanguage.english: 'Not sent. Tap to try again.',
    AppLanguage.telugu: 'పంపలేదు. మళ్ళీ ప్రయత్నించడానికి నొక్కండి.',
    AppLanguage.hindi: 'नहीं भेजा गया। फिर से कोशिश के लिए दबाइए।',
    AppLanguage.kannada: 'ಕಳುಹಿಸಲಾಗಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲು ಒತ್ತಿ.',
  },
  'stCancelled': {
    AppLanguage.english: 'Not sent',
    AppLanguage.telugu: 'పంపలేదు',
    AppLanguage.hindi: 'नहीं भेजा',
    AppLanguage.kannada: 'ಕಳುಹಿಸಿಲ್ಲ',
  },
  'reference': {
    AppLanguage.english: 'Reference',
    AppLanguage.telugu: 'రిఫరెన్స్ నంబర్',
    AppLanguage.hindi: 'संदर्भ नंबर',
    AppLanguage.kannada: 'ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ',
  },
  'actionSent': {
    AppLanguage.english:
        'Done. Your request has been sent, and the Kissan Mithar team will contact you. You can see it under My Requests.',
    AppLanguage.telugu:
        'అయిపోయింది. మీ అభ్యర్థన పంపాను, కిసాన్ మిత్ర బృందం మిమ్మల్ని సంప్రదిస్తుంది. నా అభ్యర్థనలు లో చూడవచ్చు.',
    AppLanguage.hindi:
        'हो गया। आपका अनुरोध भेज दिया है, किसान मित्र की टीम आपसे संपर्क करेगी। आप इसे मेरे अनुरोध में देख सकते हैं।',
    AppLanguage.kannada:
        'ಆಯಿತು. ನಿಮ್ಮ ವಿನಂತಿ ಕಳುಹಿಸಿದ್ದೇನೆ, ಕಿಸಾನ್ ಮಿತ್ರ ತಂಡ ನಿಮ್ಮನ್ನು ಸಂಪರ್ಕಿಸುತ್ತದೆ. ನನ್ನ ವಿನಂತಿಗಳು ನಲ್ಲಿ ನೋಡಬಹುದು.',
  },
  'actionCancelled': {
    AppLanguage.english: 'Okay, I have not sent it. Tell me what to change.',
    AppLanguage.telugu: 'సరే, పంపలేదు. ఏమి మార్చాలో చెప్పండి.',
    AppLanguage.hindi: 'ठीक है, नहीं भेजा। बताइए क्या बदलना है।',
    AppLanguage.kannada: 'ಸರಿ, ಕಳುಹಿಸಿಲ್ಲ. ಏನು ಬದಲಿಸಬೇಕು ಹೇಳಿ.',
  },
  'actionFailed': {
    AppLanguage.english:
        'I could not send it right now. Please check your internet and tap Confirm again.',
    AppLanguage.telugu:
        'ఇప్పుడు పంపలేకపోయాను. ఇంటర్నెట్ చూసి మళ్ళీ నిర్ధారించండి నొక్కండి.',
    AppLanguage.hindi:
        'अभी भेज नहीं पाया। इंटरनेट जाँचकर फिर से पक्का करें दबाइए।',
    AppLanguage.kannada:
        'ಈಗ ಕಳುಹಿಸಲು ಆಗಲಿಲ್ಲ. ಇಂಟರ್ನೆಟ್ ನೋಡಿ ಮತ್ತೆ ಖಚಿತಪಡಿಸಿ ಒತ್ತಿ.',
  },
  'signInToSend': {
    AppLanguage.english:
        'Please sign in to the app first, then I can send this for you.',
    AppLanguage.telugu:
        'ముందు యాప్‌లో లాగిన్ అవ్వండి, తర్వాత నేను ఇది పంపుతాను.',
    AppLanguage.hindi: 'पहले ऐप में लॉग इन कीजिए, फिर मैं इसे भेज दूँगा।',
    AppLanguage.kannada:
        'ಮೊದಲು ಆ್ಯಪ್‌ಗೆ ಲಾಗಿನ್ ಆಗಿ, ನಂತರ ನಾನು ಇದನ್ನು ಕಳುಹಿಸುತ್ತೇನೆ.',
  },
};

String aiText(String key, AppLanguage lang) =>
    _aiText[key]?[lang] ?? _aiText[key]?[AppLanguage.english] ?? key;

const _yesWords = {
  'yes',
  'yeah',
  'yep',
  'ok',
  'okay',
  'confirm',
  'send',
  'send it',
  'go ahead',
  'sure',
  'correct',
  'right',
  'haan',
  'han',
  'haa',
  'ha',
  'ji',
  'haan ji',
  'ji haan',
  'theek hai',
  'thik hai',
  'bhej do',
  'bhejo',
  'हाँ',
  'हां',
  'जी',
  'हाँ जी',
  'जी हाँ',
  'ठीक है',
  'भेज दो',
  'भेजो',
  'सही है',
  'avunu',
  'avnu',
  'sare',
  'saree',
  'pampandi',
  'pampu',
  'అవును',
  'సరే',
  'పంపండి',
  'పంపు',
  'అవునండి',
  'సరేనండి',
  'houdu',
  'haudu',
  'sari',
  'kalisi',
  'ಹೌದು',
  'ಸರಿ',
  'ಕಳುಹಿಸಿ',
  'ಹೌದು ಕಳುಹಿಸಿ',
};
const _noWords = {
  'no',
  'nope',
  'cancel',
  'dont',
  "don't",
  'do not',
  'stop',
  'wait',
  'change',
  'nahi',
  'nahin',
  'mat',
  'mat bhejo',
  'नहीं',
  'मत',
  'मत भेजो',
  'रुको',
  'बदलो',
  'vaddu',
  'kaadu',
  'aagu',
  'వద్దు',
  'కాదు',
  'ఆగు',
  'ఆగండి',
  'మార్చు',
  'beda',
  'illa',
  'ಬೇಡ',
  'ಇಲ್ಲ',
  'ನಿಲ್ಲಿಸಿ',
  'ಬದಲಿಸಿ',
};

/// Small words that do not change a yes ("yes please", "send it now", "సరే అండి").
const _fillers = {
  'it',
  'please',
  'now',
  'do',
  'andi',
  'అండి',
  'జీ',
  'जी',
  'ji',
  'kar',
  'करो',
  'ಮಾಡಿ',
};

/// True for a short "yes, send it", false for "no / change it", null for anything else
/// (then the message goes to KM 360 as usual, e.g. "make it 6 workers").
bool? answerToCard(String text) {
  final t = text
      .toLowerCase()
      .replaceAll(RegExp(r'[.,!?।\u0964"]'), ' ')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();
  if (t.isEmpty || t.split(' ').length > 4) return null;
  if (_noWords.contains(t) || _noWords.any((w) => t.split(' ').contains(w))) {
    return false;
  }
  if (_yesWords.contains(t)) return true;
  final words = t.split(' ');
  if (words.any(_yesWords.contains) &&
      words.every((w) => _yesWords.contains(w) || _fillers.contains(w))) {
    return true;
  }
  return null;
}

String _speechCode(AppLanguage lang) {
  switch (lang) {
    case AppLanguage.telugu:
      return 'te-IN';
    case AppLanguage.hindi:
      return 'hi-IN';
    case AppLanguage.kannada:
      return 'kn-IN';
    case AppLanguage.english:
      return 'en-IN';
  }
}

class AIAssistantNotifier extends StateNotifier<AIAssistantStateData> {
  final TTSProvider _ttsProvider;
  final VoiceRecorder _recorder;
  final SpeechPlayer _player;
  final AIOrchestrator _orchestrator;
  final PhotoUploader _photos;

  /// The phone's own speech recognition, for the farmer's words while they talk. Null: record only.
  final LiveSpeech? _live;

  /// How long an answer waits for its voice before it is shown anyway.
  final Duration _voiceWait;

  /// How loud the farmer is while KM 360 listens, 0 to 1, for the voice waves. Kept out of [state]
  /// so the chat is not rebuilt ten times a second.
  final ValueNotifier<double> voiceLevel = ValueNotifier(0);

  /// KM 360's starting language (Telugu unless set otherwise). (used until the farmer says something).
  AppLanguage currentLanguage;

  /// The language the conversation is actually in: what the farmer last spoke or typed, as detected
  /// by the server. KM 360's own notices and the phone-voice fallback follow it.
  AppLanguage _talkLanguage;
  AppLanguage get talkLanguage => _talkLanguage;

  /// Server conversation id, so KM 360 remembers earlier answers (e.g. the question before the soil values).
  String? _sessionId;

  /// What the conversation is about (crop, stage, request details), as the server last gave it.
  /// Sent back only while there is no saved conversation (a guest); otherwise the server keeps it.
  Map<String, dynamic>? _conversationState;

  /// Bumped whenever the farmer interrupts, so a reply voice that arrives late is not played.
  int _speechTurn = 0;

  /// Bumped for every question, so an answer the farmer no longer wants (they asked again while
  /// KM 360 was thinking) is dropped.
  int _replyTurn = 0;

  /// The phone can reach the internet. Without it the mic and sending wait, and nothing typed is lost.
  bool online = true;

  /// How long each step of a turn takes (mic, words, answer, voice).
  final VoiceMetrics metrics;

  AIAssistantNotifier(
    this._ttsProvider,
    this._recorder,
    this._player,
    this._orchestrator,
    this._photos, {
    this.currentLanguage = AppLanguage.english,
    bool greet = true,
    LiveSpeech? live,
    Duration voiceWait = const Duration(seconds: 8),
    VoiceMetrics? metrics,
  }) : _live = live,
       _voiceWait = voiceWait,
       metrics = metrics ?? VoiceMetrics(),
       _talkLanguage = currentLanguage,
       super(AIAssistantStateData(state: AIAssistantState.idle, messages: [])) {
    _init(greet);
  }

  Future<void> _init(bool greet) async {
    try {
      await _ttsProvider.init();
    } catch (_) {
      // Replies are still shown as text.
    }
    _ttsProvider.setOnCompletionCallback(_afterSpeaking);
    if (!mounted || !greet) return;
    final greeting = aiText('greeting', currentLanguage);
    _addMessage(
      AIMessage(text: greeting, isUser: false, timestamp: DateTime.now()),
    );
    await _say(greeting, currentLanguage);
  }

  /// Follows the farmer into Telugu, Kannada or Hindi. English words do not switch KM 360 to
  /// English: it keeps answering in its own language unless the farmer sets the app to English.
  void _follow(String? code) {
    if (code == null) return;
    final lang = AppLanguage.fromCode(code);
    if (lang == AppLanguage.english && currentLanguage != AppLanguage.english) {
      return;
    }
    _talkLanguage = lang;
  }

  /// The farmer picked another language for KM 360 (or their saved choice just loaded).
  void updateLanguage(AppLanguage lang) {
    if (lang == currentLanguage && lang == _talkLanguage) return;
    currentLanguage = lang;
    _talkLanguage = lang;
    // Nothing said yet but the welcome: welcome them again, in the language they chose.
    final m = state.messages;
    if (m.length == 1 && !m.first.isUser && !_busy) {
      final greeting = aiText('greeting', lang);
      state = state.copyWith(
        messages: [
          AIMessage(text: greeting, isUser: false, timestamp: DateTime.now()),
        ],
      );
      _stopVoice().then((_) {
        if (mounted) _say(greeting, lang);
      });
    }
  }

  bool get _busy =>
      state.state == AIAssistantState.processing ||
      state.state == AIAssistantState.understanding ||
      state.state == AIAssistantState.listening;

  // ---------------------------------------------------------------- speaking

  /// Voice clips already made in this conversation, by language and text: "Hear again" and repeated
  /// sentences play them instead of asking the server (and paying) again. The oldest go first.
  final Map<String, Uint8List> _voiceCache = {};
  static const _voiceCacheSize = 40;

  /// Asks for every piece at once: while one plays, the next is being voiced.
  List<Future<Uint8List?>> _voice(List<String> pieces, AppLanguage lang) => [
    for (final piece in pieces) _voicePiece(piece, lang),
  ];

  Future<Uint8List?> _voicePiece(String piece, AppLanguage lang) {
    final key = '${lang.code}|$piece';
    final cached = _voiceCache.remove(key);
    if (cached != null) {
      _voiceCache[key] = cached; // now the most recently used
      return Future.value(cached);
    }
    return _orchestrator
        .speak(text: piece, languageCode: lang.code)
        .then<Uint8List?>((wav) {
          _voiceCache[key] = wav;
          if (_voiceCache.length > _voiceCacheSize) {
            _voiceCache.remove(_voiceCache.keys.first);
          }
          return wav;
        }, onError: (_) => null);
  }

  /// Speaks [text] in KM 360's natural voice (from the server), sentence by sentence so the farmer
  /// hears the start sooner; the phone's own voice says whatever the natural voice could not.
  /// [voiced] is the voice already being made for it, if any.
  Future<void> _say(
    String text,
    AppLanguage lang, {
    List<Future<Uint8List?>>? voiced,
  }) async {
    final turn = ++_speechTurn;
    state = state.copyWith(state: AIAssistantState.aiSpeaking);
    final pieces = speechChunks(text);
    voiced ??= _voice(pieces, lang);
    for (var i = 0; i < pieces.length; i++) {
      final wav = await voiced[i];
      if (!mounted || turn != _speechTurn) return;
      if (wav == null) {
        // Natural voice unavailable: the phone's own voice says the rest.
        metrics.sound(phoneVoice: true);
        try {
          await _ttsProvider.speak(
            pieces.sublist(i).join(' '),
            languageCode: _speechCode(lang),
          );
        } catch (_) {
          _afterSpeaking();
        }
        return;
      }
      final played = Completer<void>();
      metrics.sound();
      await _player.play(
        wav,
        onDone: () {
          if (!played.isCompleted) played.complete();
        },
      );
      await played.future;
      if (!mounted || turn != _speechTurn) return;
    }
    _afterSpeaking();
  }

  void _afterSpeaking() {
    if (!mounted || state.state != AIAssistantState.aiSpeaking) return;
    // The mic stays off until the farmer taps it.
    state = state.copyWith(state: AIAssistantState.readyToListen);
  }

  Future<void> _stopVoice() async {
    _speechTurn++;
    await _player.stop();
    await _ttsProvider.stop();
  }

  /// Says one of KM 360's earlier replies again (the farmer tapped "Hear again").
  Future<void> sayAgain(String text) async {
    if (_busy || text.trim().isEmpty) return;
    await _stopVoice();
    await _say(text, _talkLanguage);
  }

  void stopSpeaking() async {
    final wasSpeaking = state.state == AIAssistantState.aiSpeaking;
    if (wasSpeaking) metrics.interrupt();
    await _stopVoice();
    await _live?.cancel();
    await _recorder.cancel();
    if (mounted) {
      state = state.copyWith(
        state: wasSpeaking
            ? AIAssistantState.interrupted
            : AIAssistantState.readyToListen,
      );
    }
  }

  /// The farmer tried to talk or send while the phone has no internet.
  void offline() => _notice('offline');

  // ---------------------------------------------------------------- listening

  /// What the phone's speech recognition has heard so far in this turn.
  String _heard = '';

  /// Completes when the phone's speech recognition has ended (null when it is not running).
  Completer<void>? _liveEnded;

  /// The voice note recorder is running (it gives the voice level in a browser, and the audio for
  /// the server when the phone could not make out the words).
  bool _recordingOn = false;

  /// Starts hearing the farmer (they tapped the mic).
  Future<void> startListening() async {
    if (state.state == AIAssistantState.understanding ||
        state.state == AIAssistantState.listening) {
      return;
    }
    if (!online) {
      offline();
      return;
    }
    // Asking again while KM 360 is still thinking: that answer is no longer wanted.
    if (state.state == AIAssistantState.processing) _replyTurn++;
    metrics.begin(byVoice: true);
    await _stopVoice();
    _heard = '';
    _liveEnded = null;
    _recordingOn = false;
    voiceLevel.value = 0;
    void level(double v) {
      if (mounted) voiceLevel.value = v;
    }

    final live = _live;
    if (live != null) {
      final ended = Completer<void>();
      _liveEnded = ended;
      final started = await live.start(
        localeId: _speechCode(_talkLanguage),
        onWords: (words, done) => _onWords(ended, words, done),
        onLevel: level,
      );
      if (!started) _liveEnded = null;
    }
    if (_liveEnded == null || !live!.reportsLevel) {
      _recordingOn = await _recorder.start(
        onAutoStop: () => stopListening(),
        onLevel: level,
      );
    }
    if (!mounted) return;
    if (_liveEnded == null && !_recordingOn) {
      metrics.fail('voiceUnavailable');
      _notice('voiceUnavailable');
      state = state.copyWith(state: AIAssistantState.readyToListen);
      return;
    }
    metrics.listening();
    state = state.copyWith(
      state: AIAssistantState.listening,
      partialTranscript: _heard.isEmpty ? null : _heard,
    );
    // Recognition already ended while the recorder was starting.
    if (_liveEnded?.isCompleted == true &&
        (_heard.isNotEmpty || !_recordingOn)) {
      await stopListening();
    }
  }

  /// Words from the phone's speech recognition: shown as the farmer talks, and answered as soon as
  /// recognition ends after they pause.
  void _onWords(Completer<void> turn, String words, bool done) {
    if (turn != _liveEnded || turn.isCompleted || !mounted) return;
    if (words.trim().isNotEmpty && words.trim() != _heard) {
      _heard = words.trim();
      metrics.words();
    }
    if (done) turn.complete();
    if (state.state != AIAssistantState.listening) return;
    state = state.copyWith(
      state: AIAssistantState.listening,
      partialTranscript: _heard.isEmpty ? null : _heard,
    );
    // Recognition that ends with nothing heard (a browser gives up early) leaves the recorder
    // listening, if it is running.
    if (done && (_heard.isNotEmpty || !_recordingOn)) stopListening();
  }

  /// Ends listening (the farmer tapped, or paused after speaking) and sends what they said: the
  /// words the phone heard straight away, otherwise the voice note through the server.
  Future<void> stopListening() async {
    if (state.state != AIAssistantState.listening) return;
    metrics.speechEnd();
    state = state.copyWith(
      state: AIAssistantState.understanding,
      partialTranscript: _heard.isEmpty ? null : _heard,
    );
    voiceLevel.value = 0;
    final recorded = _recordingOn
        ? _recorder.stop()
        : Future<RecordedAudio?>.value(null);
    _recordingOn = false;
    final ended = _liveEnded;
    if (ended != null && !ended.isCompleted) {
      await _live?.stop();
      // The last words come just after stopping; the wait is short so the answer is not held up.
      await ended.future.timeout(
        const Duration(milliseconds: 800),
        onTimeout: () {},
      );
    }
    _liveEnded = null;
    final audio = await recorded;
    if (!mounted) return;

    if (_heard.isNotEmpty) {
      metrics.heard();
      await _send(_heard, byVoice: true);
      return;
    }
    if (audio == null) {
      metrics.fail('notHeard');
      _notice('notHeard');
      state = state.copyWith(state: AIAssistantState.readyToListen);
      return;
    }

    try {
      final transcript = await _orchestrator.transcribe(
        audio: audio,
        languageCode: currentLanguage.code,
      );
      if (!mounted) return;
      if (transcript.text.isEmpty) {
        metrics.fail('notHeard');
        _notice('notHeard');
        state = state.copyWith(state: AIAssistantState.readyToListen);
        return;
      }
      metrics.heard(byServer: true);
      _follow(transcript.languageCode);
      await _send(transcript.text, byVoice: true);
    } catch (_) {
      if (!mounted) return;
      metrics.fail('voiceFailed');
      _notice('voiceFailed');
      state = state.copyWith(state: AIAssistantState.readyToListen);
    }
  }

  // ---------------------------------------------------------------- messages

  /// A typed question, optionally with a leaf photo (goes to the KM 360 disease model).
  Future<void> sendText(String text, {Uint8List? photo}) async {
    if (_busy) return;
    var message = text.trim();
    if (message.isEmpty && photo == null) return;
    if (message.isEmpty) message = aiText('photoMessage', _talkLanguage);
    metrics.begin(byVoice: false);
    metrics.heard();
    await _stopVoice();
    await _send(message, photo: photo);
  }

  Future<void> _send(
    String text, {
    Uint8List? photo,
    bool byVoice = false,
  }) async {
    if (photo != null) _lastPhoto = photo;
    // "Yes" / "no" to a request card waiting for the farmer is answered here, not by the server.
    final waiting = _waitingRequest;
    if (waiting != null && photo == null) {
      final answer = answerToCard(text);
      if (answer != null) {
        _addMessage(
          AIMessage(
            text: text,
            isUser: true,
            byVoice: byVoice,
            timestamp: DateTime.now(),
          ),
        );
        if (answer) {
          await confirmAction(waiting.action!.id);
        } else {
          await cancelAction(waiting.action!.id);
        }
        return;
      }
    }
    _addMessage(
      AIMessage(
        text: text,
        isUser: true,
        hasPhoto: photo != null,
        photo: photo,
        byVoice: byVoice,
        timestamp: DateTime.now(),
      ),
    );
    state = state.copyWith(
      state: AIAssistantState.processing,
      partialTranscript: null,
    );
    final turn = ++_replyTurn;
    final measured = metrics.current;

    try {
      final reply = await _orchestrator.send(
        text: text,
        languageCode: _talkLanguage.code,
        sessionId: _sessionId,
        imageBase64: photo != null ? base64Encode(photo) : null,
        byVoice: byVoice,
        state: _sessionId == null ? _conversationState : null,
      );
      if (reply.sessionId != null) _sessionId = reply.sessionId;
      if (reply.state != null) _conversationState = reply.state;
      // The farmer asked again before this answer came: it is not shown or said.
      if (!mounted || turn != _replyTurn) return;
      metrics.reply();
      _follow(reply.languageCode);
      // The answer shows when its voice is ready, so the farmer hears it as it appears instead of
      // several seconds later. A slow voice does not hold the text back for long.
      final voiced = _voice(speechChunks(reply.reply), _talkLanguage);
      await voiced.first.timeout(_voiceWait, onTimeout: () => null);
      if (!mounted || turn != _replyTurn) return;
      _addMessage(
        AIMessage(text: reply.reply, isUser: false, timestamp: DateTime.now()),
      );
      for (final action in reply.actions) {
        // A new request replaces one the farmer had not answered (they asked for a change).
        if (action.isSubmit) _markWaiting(ActionStatus.replaced);
        _addMessage(
          AIMessage(
            text: '',
            isUser: false,
            timestamp: DateTime.now(),
            action: action,
          ),
        );
      }
      await _say(reply.reply, _talkLanguage, voiced: voiced);
      if (identical(metrics.current, measured)) metrics.end();
    } catch (_) {
      if (!mounted || turn != _replyTurn) return;
      metrics.fail('noAnswer');
      _notice('offline');
      state = state.copyWith(state: AIAssistantState.error);
    }
  }

  // ---------------------------------------------------------------- request cards

  /// Last leaf photo sent in this chat; goes with a disease or fertilizer request to the experts.
  Uint8List? _lastPhoto;

  /// The request card still waiting for the farmer's yes or no.
  AIMessage? get _waitingRequest {
    for (final m in state.messages.reversed) {
      if (m.action?.isSubmit == true &&
          (m.actionStatus == ActionStatus.waiting ||
              m.actionStatus == ActionStatus.failed)) {
        return m;
      }
    }
    return null;
  }

  void _markWaiting(ActionStatus status) {
    final w = _waitingRequest;
    if (w != null) _setStatus(w.action!.id, status);
  }

  void _setStatus(String id, ActionStatus status, {String? reference}) {
    state = state.copyWith(
      messages: [
        for (final m in state.messages)
          m.action?.id == id ? m.withStatus(status, reference: reference) : m,
      ],
    );
  }

  AIMessage? _card(String id) {
    for (final m in state.messages) {
      if (m.action?.id == id) return m;
    }
    return null;
  }

  /// The farmer confirmed a request card: file it with their own login.
  Future<void> confirmAction(String id) async {
    final card = _card(id);
    if (card == null ||
        !card.action!.isSubmit ||
        !(card.actionStatus == ActionStatus.waiting ||
            card.actionStatus == ActionStatus.failed)) {
      return;
    }
    await _stopVoice();
    _setStatus(id, ActionStatus.sending);
    state = state.copyWith(state: AIAssistantState.executingAction);
    try {
      final photos = <String>[];
      if (card.action!.attachPhoto && _lastPhoto != null) {
        final url = await _photos.upload(_lastPhoto!);
        if (url != null) photos.add(url);
      }
      final ref = await _orchestrator.submitAction(
        card.action!,
        photoUrls: photos,
      );
      if (!mounted) return;
      _setStatus(id, ActionStatus.sent, reference: ref);
      final said = aiText('actionSent', _talkLanguage);
      _addMessage(
        AIMessage(text: said, isUser: false, timestamp: DateTime.now()),
      );
      await _say(said, _talkLanguage);
    } catch (e) {
      if (!mounted) return;
      _setStatus(id, ActionStatus.failed);
      final key = _isSignInError(e) ? 'signInToSend' : 'actionFailed';
      final said = aiText(key, _talkLanguage);
      _addMessage(
        AIMessage(
          text: said,
          isUser: false,
          isNotice: true,
          timestamp: DateTime.now(),
        ),
      );
      await _say(said, _talkLanguage);
    }
  }

  /// The farmer said no, or wants to change something: nothing is sent.
  Future<void> cancelAction(String id) async {
    final card = _card(id);
    if (card == null || card.actionStatus == ActionStatus.sent) return;
    _setStatus(id, ActionStatus.cancelled);
    final said = aiText('actionCancelled', _talkLanguage);
    _addMessage(
      AIMessage(text: said, isUser: false, timestamp: DateTime.now()),
    );
    await _say(said, _talkLanguage);
  }

  static bool _isSignInError(Object e) {
    final s = e.toString();
    return s.contains('401') || s.contains('403');
  }

  void _notice(String key) {
    _addMessage(
      AIMessage(
        text: aiText(key, _talkLanguage),
        isUser: false,
        isNotice: true,
        timestamp: DateTime.now(),
      ),
    );
  }

  void _addMessage(AIMessage message) {
    state = state.copyWith(messages: List.from(state.messages)..add(message));
  }

  @override
  void dispose() {
    _speechTurn++;
    _player.stop();
    _ttsProvider.stop();
    _live?.cancel();
    _recorder.cancel();
    voiceLevel.dispose();
    super.dispose();
  }
}

final ttsProvider = Provider<TTSProvider>((ref) => LocalTTSProvider());
final voiceRecorderProvider = Provider<VoiceRecorder>(
  (ref) => DeviceVoiceRecorder(),
);
final speechPlayerProvider = Provider<SpeechPlayer>(
  (ref) => DeviceSpeechPlayer(),
);
final liveSpeechProvider = Provider<LiveSpeech?>((ref) => DeviceLiveSpeech());

/// The phone can reach the internet (the app's connection check).
final km360OnlineProvider = Provider<bool>(
  (ref) => ref.watch(connectionStatusProvider),
);

/// The languages a farmer can choose for KM 360.
const km360Languages = [
  AppLanguage.telugu,
  AppLanguage.hindi,
  AppLanguage.english,
];

/// KM 360's language: Telugu until the farmer picks another, and their pick is kept on the phone.
/// It is KM 360's own choice, separate from the app language.
class Km360LanguageNotifier extends StateNotifier<AppLanguage> {
  static const prefKey = 'km360_language';

  Km360LanguageNotifier() : super(AppLanguage.telugu) {
    _load();
  }

  Future<void> _load() async {
    try {
      final code = (await SharedPreferences.getInstance()).getString(prefKey);
      if (!mounted || code == null) return;
      final lang = AppLanguage.fromCode(code);
      if (km360Languages.contains(lang)) state = lang;
    } catch (_) {
      // Stays in Telugu.
    }
  }

  Future<void> choose(AppLanguage lang) async {
    state = lang;
    try {
      await (await SharedPreferences.getInstance()).setString(
        prefKey,
        lang.code,
      );
    } catch (_) {
      // Used for now, just not remembered.
    }
  }
}

final km360LanguageChoiceProvider =
    StateNotifierProvider<Km360LanguageNotifier, AppLanguage>(
      (ref) => Km360LanguageNotifier(),
    );

/// The language KM 360 talks in.
final km360LanguageProvider = Provider<AppLanguage>(
  (ref) => ref.watch(km360LanguageChoiceProvider),
);

/// [text] split into at most three pieces to voice one after another, so KM 360 starts talking
/// sooner. Gemini's voice needs about 5 seconds to start whatever the length, plus a little per
/// word, so a short first piece is heard while the rest is made. The first piece is the first
/// sentence, or its first phrase (up to a comma) when the sentence is long; the second is a few
/// sentences, up to about 120 characters; the third is the rest. Splits only after . ! ? or the
/// Hindi danda followed by a space, so "2.5 kg" stays whole.
List<String> speechChunks(String text) {
  final sentences = text
      .trim()
      .split(RegExp(r'(?<=[.!?।])\s+|\n+'))
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toList();
  if (sentences.isEmpty) return [text.trim()];
  var first = sentences.removeAt(0);
  // A single word ("Namaste!", "సరే.") is too short to be worth its own request.
  while (!first.contains(' ') && sentences.isNotEmpty) {
    first = '$first ${sentences.removeAt(0)}';
  }
  // A long first sentence: its first phrase is said first.
  if (first.length > 60) {
    final comma = RegExp(
      r'[,،]\s+',
    ).allMatches(first).where((m) => m.start >= 20).firstOrNull;
    if (comma != null && first.length - comma.end >= 10) {
      sentences.insert(0, first.substring(comma.end));
      first = first.substring(0, comma.start + 1);
    }
  }
  if (sentences.isEmpty) return [first];
  final second = [sentences.removeAt(0)];
  while (sentences.isNotEmpty &&
      second.join(' ').length + 1 + sentences.first.length <= 120) {
    second.add(sentences.removeAt(0));
  }
  return [
    first,
    second.join(' '),
    if (sentences.isNotEmpty) sentences.join(' '),
  ];
}

final aiOrchestratorProvider = Provider<AIOrchestrator>(
  (ref) => LiveAIOrchestrator(),
);
final photoUploaderProvider = Provider<PhotoUploader>(
  (ref) => CloudinaryPhotoUploader(),
);

final aiAssistantProvider =
    StateNotifierProvider<AIAssistantNotifier, AIAssistantStateData>((ref) {
      final notifier = AIAssistantNotifier(
        ref.watch(ttsProvider),
        ref.watch(voiceRecorderProvider),
        ref.watch(speechPlayerProvider),
        ref.watch(aiOrchestratorProvider),
        ref.watch(photoUploaderProvider),
        // Read, not watched: a new language must not throw the conversation away.
        currentLanguage: ref.read(km360LanguageProvider),
        live: ref.watch(liveSpeechProvider),
      );
      ref.listen<AppLanguage>(
        km360LanguageProvider,
        (_, lang) => notifier.updateLanguage(lang),
      );
      notifier.online = ref.read(km360OnlineProvider);
      ref.listen<bool>(km360OnlineProvider, (_, on) => notifier.online = on);
      return notifier;
    });
