import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/localization/app_language.dart';
import '../../../../core/routing/app_router.dart';
import '../../../../core/voice/voice_bar.dart';
import '../../../../core/voice/voice_guide.dart';
import '../../../../shared/widgets/farmer_app_bar.dart';
import '../../../../shared/widgets/farmer_illustration_banner.dart';
import '../../../../shared/widgets/large_button.dart';
import '../../providers/auth_provider.dart';
import '../../../../l10n/app_localizations.dart';
import '../login_messages.dart';

class PhoneAuthScreen extends ConsumerStatefulWidget {
  const PhoneAuthScreen({super.key});

  @override
  ConsumerState<PhoneAuthScreen> createState() => _PhoneAuthScreenState();
}

class _PhoneAuthScreenState extends ConsumerState<PhoneAuthScreen> {
  final TextEditingController _phoneController = TextEditingController();
  bool _isSending = false;
  late final VoiceGuide _guide;

  @override
  void initState() {
    super.initState();
    _guide = ref.read(voiceGuideProvider);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _say('phone.prompt');
    });
  }

  @override
  void dispose() {
    _guide.stop(owner: this);
    _phoneController.dispose();
    super.dispose();
  }

  void _say(String? prompt) {
    if (prompt == null) return;
    _guide.say([VoiceLine.prompt(prompt, ref.read(languageNotifierProvider).code)], owner: this);
  }

  Future<void> _onSendOtp() async {
    final l10n = AppLocalizations.of(context)!;
    final phone = _phoneController.text.trim();
    if (!isValidIndianMobile(phone)) {
      _showError(l10n.enterValidMobile);
      _say('phone.invalid');
      return;
    }
    await _guide.stop(owner: this);

    final displayNumber = '+91$phone';
    setState(() => _isSending = true);

    // The server sends the code by SMS; it never comes back to the app.
    final outcome = await ref.read(authProvider.notifier).sendOtp(displayNumber);

    if (!mounted) return;
    setState(() => _isSending = false);

    // A code sent moments ago (asked again too soon) is still on its way: go and enter it.
    if (outcome.ok || outcome.problem == LoginProblem.waitBeforeResend) {
      if (!outcome.ok) _showError(loginProblemMessage(l10n, outcome, sendingCode: true));
      context.pushNamed(
        AppRoutes.otpVerify,
        extra: {
          'phoneNumber': displayNumber,
          'resendAfterSeconds': outcome.waitSeconds ?? 30,
        },
      );
    } else {
      _showError(loginProblemMessage(l10n, outcome, sendingCode: true));
      _say(loginProblemPrompt(outcome.problem));
    }
  }

  void _showError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message), backgroundColor: Colors.red),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final lang = ref.watch(languageNotifierProvider).code;
    // The language was changed here (the language button): say it again in that language.
    ref.listen(languageNotifierProvider, (before, now) {
      if (before != now) _say('phone.prompt');
    });

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FarmerAppBar(
        // Opened straight from the splash screen (language chosen earlier): back is the language.
        onBackTap: () => context.canPop() ? context.pop() : context.go('/language'),
        showTractorIcon: true,
        showBrandTitle: true,
        showLanguagePill: true,
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 12.0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const SizedBox(height: 8),

                  // Farmer Illustration Banner
                  const FarmerIllustrationBanner(),

                  const SizedBox(height: 18),

                  VoiceBar(
                    text: VoiceLine.prompt('phone.prompt', lang).words,
                    onReplay: () => _guide.replay(owner: this),
                  ),

                  const SizedBox(height: 22),

                  // Headline
                  Center(
                    child: Text(
                      l10n.enterYourMobileNumber,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                        color: AppColors.textPrimary,
                        height: 1.25,
                        letterSpacing: -0.4,
                      ),
                    ),
                  ),

                  // (Why the number is needed is in the voice guide's words above.)
                  const SizedBox(height: 22),

                  // Label
                  Text(
                    l10n.mobileNumber,
                    style: const TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      color: AppColors.textPrimary,
                    ),
                  ),

                  const SizedBox(height: 10),

                  // Compound Mobile Input Field
                  Container(
                    height: 62,
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFFC7CEC7), width: 1.5),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withAlpha(5),
                          blurRadius: 10,
                          offset: const Offset(0, 3),
                        ),
                      ],
                    ),
                    child: Row(
                      children: [
                        // +91 Prefix Box
                        Container(
                          width: 78,
                          height: double.infinity,
                          decoration: const BoxDecoration(
                            color: Color(0xFFF1EFEA),
                            borderRadius: BorderRadius.horizontal(left: Radius.circular(12)),
                          ),
                          alignment: Alignment.center,
                          child: const Text(
                            '+91',
                            style: TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w800,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ),

                        // Divider
                        Container(
                          width: 1.5,
                          height: double.infinity,
                          color: const Color(0xFFC7CEC7),
                        ),

                        // Phone Number Input
                        Expanded(
                          child: TextField(
                            controller: _phoneController,
                            keyboardType: TextInputType.phone,
                            autofillHints: const [AutofillHints.telephoneNumber],
                            inputFormatters: [
                              FilteringTextInputFormatter.digitsOnly,
                              LengthLimitingTextInputFormatter(10),
                            ],
                            style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w600,
                              color: AppColors.textPrimary,
                              letterSpacing: 1.2,
                            ),
                            decoration: InputDecoration(
                              hintText: l10n.mobileNumberHint,
                              hintStyle: const TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.w500,
                                color: Color(0xFFA5ACA5),
                                letterSpacing: 1.2,
                              ),
                              contentPadding: const EdgeInsets.symmetric(horizontal: 16),
                              border: InputBorder.none,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 28),

                  // Send OTP Button
                  LargeButton(
                    label: _isSending ? l10n.sending : l10n.sendOtp,
                    leadingIcon: Icon(
                      _isSending ? Icons.hourglass_top_rounded : Icons.send_rounded,
                      color: Colors.white,
                      size: 20,
                    ),
                    onPressed: _isSending ? null : _onSendOtp,
                  ),

                  const SizedBox(height: 16),

                  // Pre-registration data & internet disclosure + Privacy Policy link
                  Column(
                    children: [
                      Text(
                        _preLoginPrivacyNote(ref.watch(languageNotifierProvider).code),
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 12.5,
                          height: 1.45,
                          color: AppColors.textSecondary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      TextButton(
                        onPressed: () => context.push('/legal'),
                        child: Text(
                          l10n.privacyPolicyTerms,
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: AppColors.primaryGreen,
                            decoration: TextDecoration.underline,
                          ),
                        ),
                      ),
                    ],
                  ),

                  const SizedBox(height: 16),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  String _preLoginPrivacyNote(String code) {
    switch (code) {
      case 'te':
        return 'మీ మొబైల్ నంబర్ మరియు ప్రొఫైల్ వివరాలు ఖాతా నమోదు & సేవల కోసం ఇంటర్నెట్ ద్వారా సురక్షితంగా ఉపయోగించబడతాయి.';
      case 'hi':
        return 'आपका मोबाइल नंबर और प्रोफ़ाइल विवरण खाता निर्माण और कृषि सेवाओं के लिए इंटरनेट द्वारा सुरक्षित रूप से उपयोग किया जाता है।';
      case 'kn':
        return 'ಖಾತೆ ನೋಂದಣಿ ಮತ್ತು ಕೃಷಿ ಸೇವೆಗಳಿಗಾಗಿ ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಮತ್ತು ಪ್ರೊಫೈಲ್ ವಿವರಗಳನ್ನು ಇಂಟರ್ನೆಟ್ ಮೂಲಕ ಸುರಕ್ಷಿತವಾಗಿ ಬಳಸಲಾಗುತ್ತದೆ.';
      default:
        return 'Your mobile number and farmer profile are sent over HTTPS to create your account and deliver farm services.';
    }
  }
}
