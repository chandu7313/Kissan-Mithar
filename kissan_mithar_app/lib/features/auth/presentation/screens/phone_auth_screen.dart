import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/routing/app_router.dart';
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

  @override
  void dispose() {
    _phoneController.dispose();
    super.dispose();
  }

  Future<void> _onSendOtp() async {
    final l10n = AppLocalizations.of(context)!;
    final phone = _phoneController.text.trim();
    if (!isValidIndianMobile(phone)) {
      _showError(l10n.enterValidMobile);
      return;
    }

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

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: FarmerAppBar(
        onBackTap: () => context.pop(),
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

                  const SizedBox(height: 28),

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

                  const SizedBox(height: 10),

                  // Subtitle
                  Center(
                    child: Text(
                      l10n.weWillSendCode,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w500,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ),

                  const SizedBox(height: 32),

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

                  const SizedBox(height: 44),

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

                  const SizedBox(height: 24),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
