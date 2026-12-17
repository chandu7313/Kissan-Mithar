import 'package:flutter_test/flutter_test.dart';
import 'package:kissan_mithar/core/voice/voice_guide.dart';
import 'package:kissan_mithar/core/voice/voice_prompts.g.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers/voice_fakes.dart';

void main() {
  late ScriptedPlayer player;
  late VoiceGuide guide;
  final screen = Object();

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    player = ScriptedPlayer();
    guide = VoiceGuide(player: player);
    await pumpEventQueue();
  });

  tearDown(() => guide.dispose());

  test('every prompt has words in all four languages', () {
    for (final entry in VoicePromptTexts.prompts.entries) {
      expect(entry.value.keys.toSet(), {'en', 'te', 'hi', 'kn'}, reason: entry.key);
      expect(entry.value.values.every((w) => w.trim().isNotEmpty), isTrue, reason: entry.key);
    }
    expect(VoicePromptTexts.templates['name.confirm']!['te'], contains('{name}'));
  });

  test('says lines in order; a line is lit only while its sound plays', () async {
    final done = guide.say([
      const VoiceLine.prompt('lang.intro', 'en'),
      const VoiceLine.prompt('lang.name', 'te', tag: 'te'),
      const VoiceLine.prompt('lang.name', 'hi', tag: 'hi'),
    ], owner: screen);
    await pumpEventQueue();
    expect(guide.speaking, isTrue);
    expect(player.played, ['lang.intro.en']);
    player.start();
    expect(guide.tag, isNull, reason: 'the question lights nothing up');
    player.end();
    await pumpEventQueue();

    expect(player.played.last, 'lang.name.te');
    expect(guide.tag, isNull, reason: 'not lit before its sound starts');
    player.start();
    expect(guide.tag, 'te');
    player.end();
    await pumpEventQueue();
    expect(guide.tag, isNull, reason: 'cleared between lines');

    player.start();
    expect(guide.tag, 'hi');
    player.end();
    await pumpEventQueue();
    expect(await done, isTrue);
    expect(guide.tag, isNull);
    expect(guide.speaking, isFalse);
  });

  test('a clip that was never made is skipped and lights nothing', () async {
    player.missing.add('lang.name.te');
    final done = guide.say([
      const VoiceLine.prompt('lang.name', 'te', tag: 'te'),
      const VoiceLine.prompt('lang.name', 'kn', tag: 'kn'),
    ], owner: screen);
    await pumpEventQueue();
    expect(player.played, ['lang.name.te', 'lang.name.kn']);
    expect(guide.tag, isNull);
    player.start();
    expect(guide.tag, 'kn');
    player.end();
    await pumpEventQueue();
    expect(await done, isTrue, reason: 'it got to the end');
  });

  test('new words replace the old ones; only the speaking screen can stop them', () async {
    final first = guide.say([const VoiceLine.prompt('phone.prompt', 'te')], owner: screen);
    await pumpEventQueue();
    final other = Object();
    final second = guide.say([const VoiceLine.prompt('otp.prompt', 'te')], owner: other);
    expect(await first, isFalse, reason: 'cut off');
    await pumpEventQueue();
    expect(player.played, ['phone.prompt.te', 'otp.prompt.te']);

    await guide.stop(owner: screen); // the old screen closing
    expect(player.busy, isTrue, reason: "the new screen's words go on");
    await guide.stop(owner: other);
    expect(await second, isFalse);
    expect(guide.speaking, isFalse);
  });

  test('voice off: nothing is played, it is remembered, and "listen again" turns it back on', () async {
    await guide.setMuted(true);
    expect((await SharedPreferences.getInstance()).getBool(VoiceGuide.mutedKey), isTrue);
    expect(await guide.say([const VoiceLine.prompt('name.prompt', 'hi')], owner: screen), isTrue);
    expect(player.played, isEmpty);

    final again = VoiceGuide(player: ScriptedPlayer());
    await pumpEventQueue();
    expect(again.muted, isTrue, reason: 'still off after the app restarts');
    again.dispose();

    expect(await guide.replay(owner: Object()), isFalse, reason: "not another screen's words");
    final replayed = guide.replay(owner: screen);
    await pumpEventQueue();
    expect(guide.muted, isFalse);
    expect(player.played, ['name.prompt.hi']);
    player.end();
    await pumpEventQueue();
    expect(await replayed, isTrue);
  });
}
