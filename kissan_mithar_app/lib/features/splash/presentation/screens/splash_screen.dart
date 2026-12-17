import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/session/auth_status.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../auth/providers/auth_provider.dart';

class SplashScreen extends ConsumerStatefulWidget {
  final VoidCallback? onSplashComplete;

  const SplashScreen({
    super.key,
    this.onSplashComplete,
  });

  @override
  ConsumerState<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends ConsumerState<SplashScreen>
    with SingleTickerProviderStateMixin {
  late AnimationController _animationController;
  late Animation<double> _fadeAnimation;
  late Animation<double> _scaleAnimation;

  @override
  void initState() {
    super.initState();

    _animationController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1000),
    );

    _fadeAnimation = CurvedAnimation(
      parent: _animationController,
      curve: const Interval(0.0, 0.8, curve: Curves.easeIn),
    );

    _scaleAnimation = Tween<double>(begin: 0.88, end: 1.0).animate(
      CurvedAnimation(
        parent: _animationController,
        curve: const Interval(0.0, 0.8, curve: Curves.easeOutCubic),
      ),
    );

    _animationController.forward();

    // Wait for both the splash animation minimum duration AND for auth
    // state to finish loading before navigating.
    _navigateWhenReady();
  }

  /// Waits for the saved login (read on the phone, never the network) and the logo's short
  /// fade-in, then opens home, the step to resume, or the first login step.
  Future<void> _navigateWhenReady() async {
    // Just long enough for the logo to appear; a returning farmer is not kept waiting.
    final minSplashDelay = Future.delayed(const Duration(milliseconds: 900));

    // Wait until the saved login has been read (on the phone only — no network).
    ref.read(authProvider);
    final authReady = Future.doWhile(() async {
      await Future.delayed(const Duration(milliseconds: 100));
      if (!mounted) return false; // Stop polling if widget is disposed
      return authStatus.value == AuthStatus.unknown;
    });

    // Wait for both to complete
    await Future.wait([minSplashDelay, authReady]);

    if (!mounted) return;

    if (widget.onSplashComplete != null) {
      widget.onSplashComplete!();
    } else {
      // Logged in: home (or the first-run step left). Logged out: the language question, or
      // straight to the mobile number when a language was chosen before.
      context.go(startLocation(authStatus.value, languageChosen: languageChosen.value));
    }
  }

  @override
  void dispose() {
    _animationController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    final minDim = math.min(size.width, size.height);
    final logoWidth = math.min(minDim * 0.72, 300.0);

    return Scaffold(
      backgroundColor: AppColors.background,
      body: Stack(
        children: [
          // Ambient soft background glows
          Positioned(
            top: -60,
            right: -60,
            child: Container(
              width: 300,
              height: 300,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [
                    AppColors.accentSunGold.withAlpha(30),
                    Colors.transparent,
                  ],
                ),
              ),
            ),
          ),
          Positioned(
            bottom: -80,
            left: -80,
            child: Container(
              width: 340,
              height: 340,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [
                    AppColors.primaryGreen.withAlpha(20),
                    Colors.transparent,
                  ],
                ),
              ),
            ),
          ),

          // Main Center Content
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                child: AnimatedBuilder(
                  animation: _animationController,
                  builder: (context, child) {
                    return FadeTransition(
                      opacity: _fadeAnimation,
                      child: ScaleTransition(
                        scale: _scaleAnimation,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 24.0,
                            vertical: 32.0,
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Image.asset(
                                'assets/images/kissan_mithar_logo.PNG',
                                width: logoWidth,
                                fit: BoxFit.contain,
                                errorBuilder: (context, error, stackTrace) {
                                  return Icon(
                                    Icons.eco_rounded,
                                    size: logoWidth * 0.6,
                                    color: AppColors.primaryGreen,
                                  );
                                },
                              ),

                              const SizedBox(height: 16),

                              const Text(
                                'KISSAN MITHAR',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 28,
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.primaryGreen,
                                  letterSpacing: 1.2,
                                ),
                              ),

                              const SizedBox(height: 18),

                              // Tagline, in the farmer's language once one is chosen.
                              Text(
                                AppLocalizations.of(context)?.splashTagline ?? 'Your Farming Companion',
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  fontSize: 20,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.secondaryBrown,
                                  letterSpacing: 0.2,
                                  height: 1.3,
                                ),
                              ),

                              const SizedBox(height: 40),

                              // Farmer-first loading indicator
                              const SizedBox(
                                width: 28,
                                height: 28,
                                child: CircularProgressIndicator(
                                  strokeWidth: 3,
                                  valueColor: AlwaysStoppedAnimation<Color>(
                                    AppColors.primaryGreen,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
