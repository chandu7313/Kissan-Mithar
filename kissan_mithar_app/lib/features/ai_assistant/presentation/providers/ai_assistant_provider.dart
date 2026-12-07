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
      partialTranscript: partialTranscript, // We want to be able to set it to null sometimes
    );
  }
}

/// The few sentences KM 360 says on the phone itself (everything else comes from the server).
const Map<String, Map<AppLanguage, String>> _aiText = {
  'greeting': {
    AppLanguage.english: 'Hello! I am KM 360. Ask me about your crop, soil, fertilizer, water or a sick leaf. You can speak, type, or send a photo.',
    AppLanguage.telugu: 'నమస్కారం! నేను KM 360. మీ పంట, మట్టి, ఎరువు, నీరు లేదా ఆకు తెగులు గురించి అడగండి. మాట్లాడవచ్చు, టైప్ చేయవచ్చు లేదా ఫోటో పంపవచ్చు.',
    AppLanguage.hindi: 'नमस्ते! मैं KM 360 हूँ। अपनी फसल, मिट्टी, खाद, पानी या बीमार पत्ती के बारे में पूछिए। आप बोल सकते हैं, लिख सकते हैं या फोटो भेज सकते हैं।',
    AppLanguage.kannada: 'ನಮಸ್ಕಾರ! ನಾನು KM 360. ನಿಮ್ಮ ಬೆಳೆ, ಮಣ್ಣು, ಗೊಬ್ಬರ, ನೀರು ಅಥವಾ ರೋಗದ ಎಲೆ ಬಗ್ಗೆ ಕೇಳಿ. ಮಾತನಾಡಬಹುದು, ಟೈಪ್ ಮಾಡಬಹುದು ಅಥವಾ ಫೋಟೋ ಕಳುಹಿಸಬಹುದು.',
  },
  'offline': {
    AppLanguage.english: 'I could not reach KM 360. Please check your internet connection and try again.',
    AppLanguage.telugu: 'KM 360 కి కనెక్ట్ కాలేకపోయాను. మీ ఇంటర్నెట్ చూసి మళ్ళీ ప్రయత్నించండి.',
    AppLanguage.hindi: 'KM 360 से जुड़ नहीं पाया। कृपया इंटरनेट जाँचें और फिर से कोशिश करें।',
    AppLanguage.kannada: 'KM 360 ಗೆ ಸಂಪರ್ಕಿಸಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಇಂಟರ್ನೆಟ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
  'voiceUnavailable': {
    AppLanguage.english: 'Voice input is not available on this phone. Please type your question.',
    AppLanguage.telugu: 'ఈ ఫోన్‌లో వాయిస్ పనిచేయడం లేదు. దయచేసి మీ ప్రశ్నను టైప్ చేయండి.',
    AppLanguage.hindi: 'इस फोन पर आवाज़ से पूछना उपलब्ध नहीं है। कृपया अपना सवाल लिखें।',
    AppLanguage.kannada: 'ಈ ಫೋನ್‌ನಲ್ಲಿ ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ.',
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
};

String aiText(String key, AppLanguage lang) => _aiText[key]?[lang] ?? _aiText[key]?[AppLanguage.english] ?? key;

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
  final STTProvider _sttProvider;
  final AIOrchestrator _orchestrator;
  AppLanguage currentLanguage;

  /// Server conversation id, so KM 360 remembers earlier answers (e.g. the question before the soil values).
  String? _sessionId;
  bool _voiceInputAvailable = false;
  bool get voiceInputAvailable => _voiceInputAvailable;

  AIAssistantNotifier(
    this._ttsProvider,
    this._sttProvider,
    this._orchestrator, {
    this.currentLanguage = AppLanguage.english,
  }) : super(AIAssistantStateData(state: AIAssistantState.idle, messages: [])) {
    _init();
  }

  Future<void> _init() async {
    try {
      await _ttsProvider.init();
    } catch (_) {
      // Replies are still shown as text.
    }
    try {
      _voiceInputAvailable = await _sttProvider.init();
    } catch (_) {
      _voiceInputAvailable = false;
    }

    _ttsProvider.setOnCompletionCallback(() {
      if (state.state == AIAssistantState.aiSpeaking) {
        state = state.copyWith(state: AIAssistantState.readyToListen);
      }
    });

    if (!mounted) return;
    _greetUser();
  }

  void updateLanguage(AppLanguage lang) {
    currentLanguage = lang;
  }

  Future<void> _greetUser() async {
    final greeting = aiText('greeting', currentLanguage);
    _addMessage(AIMessage(text: greeting, isUser: false, timestamp: DateTime.now()));
    await _say(greeting);
  }

  Future<void> _say(String text) async {
    state = state.copyWith(state: AIAssistantState.aiSpeaking);
    try {
      await _ttsProvider.speak(text, languageCode: _speechCode(currentLanguage));
    } catch (_) {
      state = state.copyWith(state: AIAssistantState.readyToListen);
    }
  }

  bool get _busy =>
      state.state == AIAssistantState.processing || state.state == AIAssistantState.listening;

  void startListening() async {
    if (state.state == AIAssistantState.processing) return;
    if (state.state == AIAssistantState.aiSpeaking) {
      await _ttsProvider.stop();
    }
    if (!_voiceInputAvailable) {
      _addMessage(AIMessage(
        text: aiText('voiceUnavailable', currentLanguage),
        isUser: false,
        isNotice: true,
        timestamp: DateTime.now(),
      ));
      state = state.copyWith(state: AIAssistantState.readyToListen);
      return;
    }

    state = state.copyWith(state: AIAssistantState.listening, partialTranscript: null);
    await _sttProvider.startListening(
      languageCode: _speechCode(currentLanguage),
      onResult: (text) => stopListening(transcript: text),
    );
  }

  void stopListening({String? transcript}) async {
    if (state.state != AIAssistantState.listening) return;
    if (_sttProvider.isListening) await _sttProvider.stopListening();

    if (transcript != null && transcript.trim().isNotEmpty) {
      await _send(transcript.trim());
    } else {
      state = state.copyWith(state: AIAssistantState.readyToListen, partialTranscript: null);
    }
  }

  /// A typed question, optionally with a leaf photo (goes to the KM 360 disease model).
  Future<void> sendText(String text, {Uint8List? photo}) async {
    if (_busy) return;
    var message = text.trim();
    if (message.isEmpty && photo == null) return;
    if (message.isEmpty) message = aiText('photoMessage', currentLanguage);
    if (state.state == AIAssistantState.aiSpeaking) await _ttsProvider.stop();
    await _send(message, photo: photo);
  }

  Future<void> _send(String text, {Uint8List? photo}) async {
    _addMessage(AIMessage(text: text, isUser: true, hasPhoto: photo != null, timestamp: DateTime.now()));
    state = state.copyWith(state: AIAssistantState.processing, partialTranscript: null);

    try {
      final reply = await _orchestrator.send(
        text: text,
        languageCode: currentLanguage.code,
        sessionId: _sessionId,
        imageBase64: photo != null ? base64Encode(photo) : null,
      );
      if (reply.sessionId != null) _sessionId = reply.sessionId;
      if (!mounted) return;
      _addMessage(AIMessage(text: reply.reply, isUser: false, timestamp: DateTime.now()));
      await _say(reply.reply);
    } catch (_) {
      if (!mounted) return;
      _addMessage(AIMessage(
        text: aiText('offline', currentLanguage),
        isUser: false,
        isNotice: true,
        timestamp: DateTime.now(),
      ));
      state = state.copyWith(state: AIAssistantState.error);
    }
  }

  void stopSpeaking() async {
    await _ttsProvider.stop();
    state = state.copyWith(state: AIAssistantState.readyToListen);
  }

  void _addMessage(AIMessage message) {
    state = state.copyWith(messages: List.from(state.messages)..add(message));
  }
}

final ttsProvider = Provider<TTSProvider>((ref) => LocalTTSProvider());
final sttProvider = Provider<STTProvider>((ref) => DeviceSTTProvider());
final aiOrchestratorProvider = Provider<AIOrchestrator>((ref) => LiveAIOrchestrator());

final aiAssistantProvider = StateNotifierProvider<AIAssistantNotifier, AIAssistantStateData>((ref) {
  final notifier = AIAssistantNotifier(
    ref.watch(ttsProvider),
    ref.watch(sttProvider),
    ref.watch(aiOrchestratorProvider),
    currentLanguage: ref.read(languageProvider),
  );
  // Follow the app language without throwing the conversation away.
  ref.listen<AppLanguage>(languageProvider, (_, lang) => notifier.updateLanguage(lang));
  return notifier;
});
