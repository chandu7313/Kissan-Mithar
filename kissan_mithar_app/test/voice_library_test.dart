import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/voice/greeting_voice.dart';
import 'package:kissan_mithar/core/voice/voice_guide.dart';
import 'package:kissan_mithar/core/voice/voice_library.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers/voice_fakes.dart';

Uint8List audioOf(String text) => Uint8List.fromList(utf8.encode('ID3-fake-mp3:$text'));

/// The server, as far as the voice library sees it.
class FakeFetcher implements VoiceClipFetcher {
  Map<String, dynamic>? approved; // clip id -> {sha256}
  String etag = '"v1"';
  bool offline = false;
  int manifestCalls = 0;
  final Map<String, Uint8List> clips = {};
  final List<String> clipCalls = [];
  Uint8List? Function(String sha)? tamper;

  void approve(String id, Uint8List audio) {
    final sha = sha256Of(audio);
    clips[sha] = audio;
    (approved ??= {})[id] = {'sha256': sha, 'bytes': audio.length, 'source': 'tts'};
  }

  @override
  Future<({Map<String, dynamic> json, String? etag})?> manifest({String? etag}) async {
    manifestCalls++;
    if (offline) throw Exception('offline');
    if (etag == this.etag) return null;
    return (json: {'schema': 1, 'clips': approved ?? {}}, etag: this.etag);
  }

  @override
  Future<Uint8List> clip(String sha256) async {
    clipCalls.add(sha256);
    if (offline) throw Exception('offline');
    final bytes = clips[sha256];
    if (bytes == null) throw Exception('404');
    return tamper?.call(sha256) ?? bytes;
  }
}

void main() {
  final bundledPending = audioOf('otp.prompt.te v1');
  final bundledApproved = audioOf('lang.intro.en v1');

  String bundle({String otpApproval = 'pending', String introApproval = 'approved'}) => jsonEncode({
        'schema': 2,
        'clips': {
          'otp.prompt.te': {'sha256': sha256Of(bundledPending), 'approval': otpApproval, 'source': 'tts'},
          'lang.intro.en': {'sha256': sha256Of(bundledApproved), 'approval': introApproval, 'source': 'tts'},
        },
      });

  late FakeFetcher server;
  late MemoryVoiceClipCache cache;
  late DateTime clock;
  VoiceLibrary make({String? bundled}) => VoiceLibrary(
        fetcher: server,
        cache: cache,
        loadBundledManifest: () async => bundled ?? bundle(),
        now: () => clock,
      );

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    server = FakeFetcher()..offline = true;
    cache = MemoryVoiceClipCache();
    clock = DateTime(2026, 12, 17, 9);
  });

  group('which clips may play', () {
    test('server list never seen: bundled clips play unless marked Needs fix', () async {
      expect((await make().resolve('otp.prompt', 'te'))?.assetPath, 'voice/otp.prompt.te.mp3', reason: 'not checked yet still plays');
      final library = make(bundled: bundle(otpApproval: 'needs_fix'));
      expect(await library.resolve('otp.prompt', 'te'), isNull, reason: 'marked Needs fix');
      expect((await library.resolve('lang.intro', 'en'))?.assetPath, 'voice/lang.intro.en.mp3');
      expect(await library.resolve('name.prompt', 'kn'), isNull, reason: 'not in the build');
    });

    test('server approved the bundled audio: played from the app, nothing downloaded', () async {
      server
        ..offline = false
        ..approve('otp.prompt.te', bundledPending);
      final library = make();
      await library.refresh(force: true);
      expect((await library.resolve('otp.prompt', 'te'))?.assetPath, 'voice/otp.prompt.te.mp3');
      expect(server.clipCalls, isEmpty);
    });

    test('server withdrew approval (pending or needs fixing): not played, even if the build approved it', () async {
      server.offline = false;
      server.approved = {};
      final library = make();
      await library.refresh(force: true);
      expect(await library.resolve('lang.intro', 'en'), isNull);
    });

    test('server approved newer audio: only that clip is downloaded, checked, kept and reused', () async {
      final newer = audioOf('otp.prompt.te v2');
      server
        ..offline = false
        ..approve('otp.prompt.te', newer)
        ..approve('lang.intro.en', bundledApproved);
      final library = make();
      await library.refresh(force: true);
      final first = await library.resolve('otp.prompt', 'te');
      expect(first?.bytes, newer);
      expect(server.clipCalls, [sha256Of(newer)], reason: 'one download, not every clip');
      final again = await library.resolve('otp.prompt', 'te');
      expect(again?.bytes, newer);
      expect(server.clipCalls.length, 1, reason: 'kept on the phone');
    });

    test('a download that does not match its hash is refused, tried twice, then left alone for a while', () async {
      final newer = audioOf('otp.prompt.te v2');
      server
        ..offline = false
        ..approve('otp.prompt.te', newer)
        ..tamper = (_) => audioOf('something else');
      final library = make();
      await library.refresh(force: true);
      expect(await library.resolve('otp.prompt', 'te'), isNull);
      expect(server.clipCalls.length, 2);
      expect(await library.resolve('otp.prompt', 'te'), isNull);
      expect(server.clipCalls.length, 2, reason: 'no new tries right after failing');
      server.tamper = null;
      clock = clock.add(const Duration(minutes: 6));
      expect((await library.resolve('otp.prompt', 'te'))?.bytes, newer, reason: 'tried again later');
    });

    test('a damaged kept clip is dropped and downloaded again', () async {
      final newer = audioOf('otp.prompt.te v2');
      server
        ..offline = false
        ..approve('otp.prompt.te', newer);
      final library = make();
      await library.refresh(force: true);
      await library.resolve('otp.prompt', 'te');
      cache.corrupt(sha256Of(newer));
      expect((await library.resolve('otp.prompt', 'te'))?.bytes, newer);
      expect(server.clipCalls.length, 2);
    });
  });

  group('keeping the approved list fresh', () {
    test('asked again only after a while; unchanged list costs a 304; kept across app starts', () async {
      server
        ..offline = false
        ..approve('otp.prompt.te', bundledPending);
      final library = make();
      await library.refresh();
      expect(server.manifestCalls, 1);
      await library.refresh();
      expect(server.manifestCalls, 1, reason: 'fresh enough');
      clock = clock.add(const Duration(hours: 7));
      await library.refresh();
      expect(server.manifestCalls, 2);

      // A new start of the app, offline: the saved list still decides.
      server.offline = true;
      final restarted = make();
      expect((await restarted.resolve('otp.prompt', 'te'))?.assetPath, 'voice/otp.prompt.te.mp3');
    });

    test('offline at first start: nothing breaks, the build decides', () async {
      final library = make();
      await library.refresh(force: true);
      expect((await library.resolve('lang.intro', 'en'))?.assetPath, isNotNull);
    });
  });

  test('the phone cache keeps to its size, dropping the least recently used', () async {
    final small = MemoryVoiceClipCache(maxBytes: 100);
    final a = Uint8List(40), b = Uint8List.fromList(List.filled(40, 1)), c = Uint8List.fromList(List.filled(40, 2));
    await small.write(sha256Of(a), a);
    await small.write(sha256Of(b), b);
    await small.read(sha256Of(a)); // a used again
    await small.write(sha256Of(c), c);
    expect(small.raw(sha256Of(b)), isNull, reason: 'b was the least recently used');
    expect(small.raw(sha256Of(a)), isNotNull);
    expect(small.raw(sha256Of(c)), isNotNull);
  });

  group('carried-over line', () {
    test('the next screen says it first; it is said once and not replayed', () async {
      final player = InstantPlayer();
      final guide = VoiceGuide(player: player);
      final next = Object();
      guide.carryOver(const VoiceLine.prompt('otp.verified', 'te'));
      await guide.say([const VoiceLine.prompt('name.prompt', 'te')], owner: next);
      expect(player.played, ['otp.verified.te', 'name.prompt.te']);
      await guide.replay(owner: next);
      expect(player.played, ['otp.verified.te', 'name.prompt.te', 'name.prompt.te']);
      guide.dispose();
    });

    test('with the voice off it is dropped, not saved for later', () async {
      SharedPreferences.setMockInitialValues({VoiceGuide.mutedKey: true});
      final player = InstantPlayer();
      final guide = VoiceGuide(player: player);
      await pumpEventQueue();
      guide.carryOver(const VoiceLine.prompt('otp.verified', 'te'));
      await guide.say([const VoiceLine.prompt('name.prompt', 'te')], owner: Object());
      await guide.setMuted(false);
      await guide.say([const VoiceLine.prompt('home.welcome', 'te')], owner: Object());
      expect(player.played, ['home.welcome.te']);
      guide.dispose();
    });
  });

  group('personal greeting', () {
    late List<String> asked;
    late GreetingNameAudio? reply;
    late MemoryVoiceClipCache greetingCache;
    late GreetingVoice greeting;
    final ramulu = audioOf('రాములు గారు!');

    setUp(() {
      asked = [];
      reply = GreetingNameAudio(reliable: true, audio: ramulu);
      greetingCache = MemoryVoiceClipCache();
      greeting = GreetingVoice(
        fetch: (lang, name) async {
          asked.add('$lang:$name');
          return reply;
        },
        cache: greetingCache,
      );
    });

    List<String> ids(List<VoiceLine> lines) => lines.map(lineId).toList();

    test('shown words: lead-in, name and honorific', () {
      expect(GreetingVoice.text('te', 'రాములు'), 'కిసాన్ మిథార్‌కు స్వాగతం, రాములు గారు!');
      expect(GreetingVoice.text('en', 'Ram'), 'Welcome to Kissan Mithar, Ram!');
      expect(GreetingVoice.text('hi', 'राम'), 'किसान मिथार में आपका स्वागत है, राम जी!');
      expect(GreetingVoice.text('kn', 'ರಾಮಪ್ಪ'), 'ಕಿಸಾನ್ ಮಿಥಾರ್‌ಗೆ ಸ್ವಾಗತ, ರಾಮಪ್ಪ ಅವರೇ!');
    });

    test('name audio asked once, then kept on the phone', () async {
      final first = await greeting.lines('రాములు', 'te');
      expect(ids(first).first, 'home.welcome_lead.te');
      expect(first.last.audio, ramulu);
      expect(first.last.text, 'రాములు గారు!');
      final again = await greeting.lines('రాములు', 'te');
      expect(again.last.audio, ramulu);
      expect(asked, ['te:రాములు'], reason: 'no second request');
    });

    test('a new name (or language) is asked again', () async {
      await greeting.lines('రాములు', 'te');
      await greeting.lines('రాములు గౌడ్', 'te');
      expect(asked, ['te:రాములు', 'te:రాములు గౌడ్']);
    });

    test('a name the voice cannot say: plain welcome, remembered, not asked every time', () async {
      reply = const GreetingNameAudio(reliable: false);
      expect(ids(await greeting.lines('ರಾಮಪ್ಪ', 'kn')), ['home.welcome.kn']);
      expect(ids(await greeting.lines('ರಾಮಪ್ಪ', 'kn')), ['home.welcome.kn']);
      expect(asked.length, 1);
    });

    test('offline: plain welcome now, asked again next time', () async {
      reply = null;
      expect(ids(await greeting.lines('राम', 'hi')), ['home.welcome.hi']);
      reply = GreetingNameAudio(reliable: true, audio: ramulu);
      expect((await greeting.lines('राम', 'hi')).length, 2);
      expect(asked.length, 2);
    });

    test('kept audio damaged: asked again instead of playing it', () async {
      await greeting.lines('రాములు', 'te');
      greetingCache.corrupt(sha256Of(ramulu));
      expect((await greeting.lines('రాములు', 'te')).last.audio, ramulu);
      expect(asked.length, 2);
    });

    test('logout forgets it', () async {
      await greeting.lines('రాములు', 'te');
      await greeting.clear();
      expect(greetingCache.length, 0);
      await greeting.lines('రాములు', 'te');
      expect(asked.length, 2);
    });
  });
}
