import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../domain/models/ai_state.dart';
import '../../domain/models/ai_message.dart';
import '../../data/services/voice_providers.dart';
import '../../data/services/live_ai_orchestrator.dart';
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
    AppLanguage.english: 'Type your question…',
    AppLanguage.telugu: 'మీ ప్రశ్న టైప్ చేయండి…',
    AppLanguage.hindi: 'अपना सवाल लिखें…',
    AppLanguage.kannada: 'ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಟೈಪ್ ಮಾಡಿ…',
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
};

String aiText(String key, AppLanguage lang) =>
    _aiText[key]?[lang] ?? _aiText[key]?[AppLanguage.english] ?? key;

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

  /// The app's language setting (used until the farmer says something).
  AppLanguage currentLanguage;

  /// The language the conversation is actually in: what the farmer last spoke or typed, as detected
  /// by the server. KM 360's own notices and the phone-voice fallback follow it.
  AppLanguage _talkLanguage;
  AppLanguage get talkLanguage => _talkLanguage;

  /// Server conversation id, so KM 360 remembers earlier answers (e.g. the question before the soil values).
  String? _sessionId;

  /// The farmer is talking (not typing): after KM 360 answers, it listens again, like a phone call.
  bool _conversationByVoice = false;

  /// Bumped whenever the farmer interrupts, so a reply voice that arrives late is not played.
  int _speechTurn = 0;

  AIAssistantNotifier(
    this._ttsProvider,
    this._recorder,
    this._player,
    this._orchestrator, {
    this.currentLanguage = AppLanguage.english,
    bool greet = true,
  }) : _talkLanguage = currentLanguage,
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
    await _say(greeting, currentLanguage, listenAfter: false);
  }

  void updateLanguage(AppLanguage lang) {
    currentLanguage = lang;
    _talkLanguage = lang;
  }

  bool get _busy =>
      state.state == AIAssistantState.processing ||
      state.state == AIAssistantState.understanding ||
      state.state == AIAssistantState.listening;

  // ---------------------------------------------------------------- speaking

  bool _listenAfterSpeaking = false;

  /// Speaks [text] in KM 360's natural voice (from the server); the phone's voice if that fails.
  Future<void> _say(
    String text,
    AppLanguage lang, {
    required bool listenAfter,
  }) async {
    final turn = ++_speechTurn;
    _listenAfterSpeaking = listenAfter;
    state = state.copyWith(state: AIAssistantState.aiSpeaking);
    try {
      final wav = await _orchestrator.speak(
        text: text,
        languageCode: lang.code,
      );
      if (!mounted || turn != _speechTurn) return;
      await _player.play(
        wav,
        onDone: () {
          if (turn == _speechTurn) _afterSpeaking();
        },
      );
      return;
    } catch (_) {
      // Natural voice unavailable: fall back to the phone's own voice below.
    }
    if (!mounted || turn != _speechTurn) return;
    try {
      await _ttsProvider.speak(text, languageCode: _speechCode(lang));
    } catch (_) {
      _afterSpeaking();
    }
  }

  void _afterSpeaking() {
    if (!mounted || state.state != AIAssistantState.aiSpeaking) return;
    state = state.copyWith(state: AIAssistantState.readyToListen);
    if (_listenAfterSpeaking && _conversationByVoice) {
      _listenAfterSpeaking = false;
      startListening(auto: true);
    }
  }

  Future<void> _stopVoice() async {
    _speechTurn++;
    _listenAfterSpeaking = false;
    await _player.stop();
    await _ttsProvider.stop();
  }

  void stopSpeaking() async {
    _conversationByVoice = false;
    await _stopVoice();
    await _recorder.cancel();
    if (mounted) state = state.copyWith(state: AIAssistantState.readyToListen);
  }

  // ---------------------------------------------------------------- listening

  bool _autoListen = false;

  /// Starts recording the farmer. [auto] is the re-listen after KM 360 answered a spoken question;
  /// if the farmer stays quiet then, the conversation simply rests.
  Future<void> startListening({bool auto = false}) async {
    if (state.state == AIAssistantState.processing ||
        state.state == AIAssistantState.understanding)
      return;
    if (state.state == AIAssistantState.listening) return;
    await _stopVoice();
    final started = await _recorder.start(onAutoStop: () => stopListening());
    if (!mounted) return;
    if (!started) {
      _conversationByVoice = false;
      _notice('voiceUnavailable');
      state = state.copyWith(state: AIAssistantState.readyToListen);
      return;
    }
    _autoListen = auto;
    state = state.copyWith(
      state: AIAssistantState.listening,
      partialTranscript: null,
    );
  }

  /// Ends the recording (the farmer tapped, or paused after speaking) and sends what they said.
  Future<void> stopListening() async {
    if (state.state != AIAssistantState.listening) return;
    final audio = await _recorder.stop();
    if (!mounted) return;
    if (audio == null) {
      if (_autoListen) {
        // Nobody spoke after the answer: stop listening quietly.
        _conversationByVoice = false;
        state = state.copyWith(state: AIAssistantState.readyToListen);
      } else {
        _notice('notHeard');
        state = state.copyWith(state: AIAssistantState.readyToListen);
      }
      return;
    }

    state = state.copyWith(state: AIAssistantState.understanding);
    try {
      final transcript = await _orchestrator.transcribe(
        audio: audio,
        languageCode: currentLanguage.code,
      );
      if (!mounted) return;
      if (transcript.text.isEmpty) {
        _notice('notHeard');
        state = state.copyWith(state: AIAssistantState.readyToListen);
        return;
      }
      if (transcript.languageCode != null)
        _talkLanguage = AppLanguage.fromCode(transcript.languageCode!);
      _conversationByVoice = true;
      await _send(transcript.text);
    } catch (_) {
      if (!mounted) return;
      _conversationByVoice = false;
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
    _conversationByVoice = false;
    await _stopVoice();
    await _send(message, photo: photo);
  }

  Future<void> _send(String text, {Uint8List? photo}) async {
    _addMessage(
      AIMessage(
        text: text,
        isUser: true,
        hasPhoto: photo != null,
        timestamp: DateTime.now(),
      ),
    );
    state = state.copyWith(
      state: AIAssistantState.processing,
      partialTranscript: null,
    );

    try {
      final reply = await _orchestrator.send(
        text: text,
        languageCode: _talkLanguage.code,
        sessionId: _sessionId,
        imageBase64: photo != null ? base64Encode(photo) : null,
      );
      if (reply.sessionId != null) _sessionId = reply.sessionId;
      if (!mounted) return;
      if (reply.languageCode != null)
        _talkLanguage = AppLanguage.fromCode(reply.languageCode!);
      _addMessage(
        AIMessage(text: reply.reply, isUser: false, timestamp: DateTime.now()),
      );
      await _say(reply.reply, _talkLanguage, listenAfter: true);
    } catch (_) {
      if (!mounted) return;
      _conversationByVoice = false;
      _notice('offline');
      state = state.copyWith(state: AIAssistantState.error);
    }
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
    _recorder.cancel();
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
final aiOrchestratorProvider = Provider<AIOrchestrator>(
  (ref) => LiveAIOrchestrator(),
);

final aiAssistantProvider =
    StateNotifierProvider<AIAssistantNotifier, AIAssistantStateData>((ref) {
      final notifier = AIAssistantNotifier(
        ref.watch(ttsProvider),
        ref.watch(voiceRecorderProvider),
        ref.watch(speechPlayerProvider),
        ref.watch(aiOrchestratorProvider),
        currentLanguage: ref.read(languageProvider),
      );
      // Follow the app language without throwing the conversation away.
      ref.listen<AppLanguage>(
        languageProvider,
        (_, lang) => notifier.updateLanguage(lang),
      );
      return notifier;
    });
