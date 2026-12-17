import 'dart:typed_data';

/// The phone's own text-to-speech. Only a fallback: KM 360 normally speaks with the server's natural voice.
abstract class TTSProvider {
  Future<void> init();
  Future<void> speak(String text, {String? languageCode});
  Future<void> stop();
  void setOnProgressCallback(
    Function(String text, int startOffset, int endOffset, String word)?
    callback,
  );
  void setOnCompletionCallback(Function()? callback);
}

/// A voice note recorded on the phone.
class RecordedAudio {
  final Uint8List bytes;
  final String mimeType;
  const RecordedAudio(this.bytes, this.mimeType);
}

/// Records the farmer's voice. Stops by itself after a pause in speech, like a person waiting for
/// the other to finish.
abstract class VoiceRecorder {
  /// Asks for the microphone if needed. False when it is refused or there is none.
  /// [onLevel] gets how loud the farmer is, 0 (quiet) to 1 (loud), several times a second.
  Future<bool> start({
    required void Function() onAutoStop,
    void Function(double level)? onLevel,
  });

  /// The recording, or null when nothing usable was recorded (no speech, too short).
  Future<RecordedAudio?> stop();

  Future<void> cancel();
  bool get isRecording;
}

/// The phone's (or browser's) own speech recognition: the farmer's words appear while they talk,
/// and KM 360 can answer the moment they stop, without uploading the recording first.
abstract class LiveSpeech {
  /// Starts hearing the farmer in [localeId] (e.g. 'te-IN'). False when this phone or browser
  /// cannot; then KM 360 records the voice note instead.
  /// [onWords] gets everything heard so far; [done] is true once recognition has ended by itself
  /// (the farmer paused) or after [stop]. [onLevel] is the voice level, 0 to 1, when known.
  Future<bool> start({
    required String localeId,
    required void Function(String words, bool done) onWords,
    void Function(double level)? onLevel,
  });

  /// Whether [start] reports the voice level (a browser does not, so the recorder runs alongside).
  bool get reportsLevel;

  /// Stops listening; the last words still come to onWords, with done.
  Future<void> stop();

  /// Stops listening and drops what was heard.
  Future<void> cancel();
}

/// Plays KM 360's spoken reply (WAV bytes from the server).
abstract class SpeechPlayer {
  /// [onDone] runs once when playback finishes or is stopped.
  Future<void> play(Uint8List wav, {required void Function() onDone});
  Future<void> stop();
}

/// Something KM 360 can do for the farmer, shown as a card under its reply.
/// A 'submit' card is a filled-in service request: it is only sent when the farmer confirms.
/// An 'open' card opens a section of the app.
class KmAction {
  final String id;
  final String kind; // 'submit' | 'open'
  final String service;
  final List<MapEntry<String, String>> details;
  final String? path;
  final Map<String, dynamic>? body;
  final bool attachPhoto;
  final String? route;

  const KmAction({
    required this.id,
    required this.kind,
    required this.service,
    this.details = const [],
    this.path,
    this.body,
    this.attachPhoto = false,
    this.route,
  });

  bool get isSubmit => kind == 'submit';

  /// Null for anything that is not a well-formed action, so a bad card is never shown.
  static KmAction? fromJson(Object? json) {
    if (json is! Map) return null;
    final id = json['id']?.toString();
    final kind = json['kind']?.toString();
    final service = json['service']?.toString();
    if (id == null || service == null || (kind != 'submit' && kind != 'open')) {
      return null;
    }
    final details = <MapEntry<String, String>>[];
    final raw = json['details'];
    if (raw is List) {
      for (final d in raw) {
        if (d is Map && d['key'] != null && d['value'] != null) {
          details.add(MapEntry(d['key'].toString(), d['value'].toString()));
        }
      }
    }
    final body = json['body'];
    return KmAction(
      id: id,
      kind: kind!,
      service: service,
      details: details,
      path: json['path']?.toString(),
      body: body is Map ? Map<String, dynamic>.from(body) : null,
      attachPhoto: json['attachPhoto'] == true,
      route: json['route']?.toString(),
    );
  }
}

/// One KM 360 reply from the server.
class AIReply {
  final String reply;

  /// Conversation id to send with the next message so the server keeps the context.
  final String? sessionId;

  /// Language the reply is in ('te', 'kn', 'hi', 'en'): the farmer's own language, detected by the server.
  final String? languageCode;

  /// Requests ready for the farmer to confirm, and app sections to open.
  final List<KmAction> actions;

  /// What the conversation is about so far (crop, stage, request details). A guest has no saved
  /// conversation, so the app sends this back with the next message; the server checks it.
  final Map<String, dynamic>? state;

  const AIReply({
    required this.reply,
    this.sessionId,
    this.languageCode,
    this.actions = const [],
    this.state,
  });
}

/// What the farmer said in a voice note, and in which language.
class Transcript {
  final String text;
  final String? languageCode;
  const Transcript(this.text, {this.languageCode});
}

abstract class AIOrchestrator {
  /// Sends one farmer message (and optional leaf photo) to KM 360. Throws when there is no usable reply.
  Future<AIReply> send({
    required String text,
    required String languageCode,
    String? sessionId,
    String? imageBase64,
    bool byVoice = false,
    Map<String, dynamic>? state,
  });

  /// Farmer's voice note to text; the server detects the language. Throws when it cannot listen.
  Future<Transcript> transcribe({
    required RecordedAudio audio,
    required String languageCode,
  });

  /// KM 360's reply as natural speech (WAV). Throws when the voice is not available.
  Future<Uint8List> speak({required String text, String? languageCode});

  /// Files a request the farmer confirmed, with their own login, at the service's own endpoint.
  /// Returns the request's reference (may be empty). Throws when it was not filed.
  Future<String> submitAction(KmAction action, {List<String> photoUrls});
}

/// Puts the leaf photo from the chat online so an expert can see it. Null when it could not.
abstract class PhotoUploader {
  Future<String?> upload(Uint8List jpeg);
}
