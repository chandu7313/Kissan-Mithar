import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/routing/app_router.dart';
import '../../../../shared/widgets/farmer_app_bar.dart';
import '../../../../l10n/app_localizations.dart';
import '../../providers/my_orchard_requests_provider.dart';
import 'orchard_plan_report_screen.dart';

/// Shows where the farmer's latest Crop and Orchard Planning request stands, straight from the server.
class PlanTrackerScreen extends ConsumerWidget {
  const PlanTrackerScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final requests = ref.watch(myOrchardRequestsProvider);

    return PopScope(
      canPop: false,
      onPopInvoked: (didPop) {
        if (didPop) return;
        context.go('/home');
      },
      child: Scaffold(
        backgroundColor: const Color(0xFFFBF9F2),
        appBar: FarmerAppBar(
          showBrandTitle: false,
          showTractorIcon: false,
          onBackTap: () {
            context.go('/home');
          },
        ),
        body: SafeArea(
          child: requests.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (_, _) => _message(
              context,
              text: l10n.planLoadFailed,
              action: OutlinedButton(
                onPressed: () => ref.invalidate(myOrchardRequestsProvider),
                child: Text(l10n.planTryAgain),
              ),
            ),
            data: (list) => list.isEmpty
                ? _message(context, text: l10n.orchardNoRequestYet)
                : RefreshIndicator(
                    onRefresh: () async => ref.refresh(myOrchardRequestsProvider.future),
                    child: _buildTracker(context, l10n, list.first),
                  ),
          ),
        ),
      ),
    );
  }

  Widget _message(BuildContext context, {required String text, Widget? action}) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, color: AppColors.textSecondary)),
            if (action != null) ...[const SizedBox(height: 16), action],
            const SizedBox(height: 16),
            TextButton(
              onPressed: () => context.go('/home'),
              child: Text(AppLocalizations.of(context)!.backToHome),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTracker(BuildContext context, AppLocalizations l10n, MyOrchardRequest request) {
    final stage = request.stage; // 0: Submitted, 1: Under Review, 2: Expert Assigned, 3: Plan Ready, 4: Completed
    final submitted = request.submittedAt;

    return SingleChildScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Header
          Text(
            l10n.planStatus,
            style: const TextStyle(
              fontSize: 26,
              fontWeight: FontWeight.bold,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            l10n.trackProgress,
            style: const TextStyle(fontSize: 15, color: AppColors.textSecondary),
          ),
          const SizedBox(height: 24),

          // 5-Stage Stepper Container
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFFE9E8E1)),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x0F6D4E45),
                  blurRadius: 12,
                  offset: Offset(0, 4),
                ),
              ],
            ),
            child: Column(
              children: [
                _buildStepperStage(
                  stageIndex: 0,
                  currentStage: stage,
                  title: l10n.stageSubmittedTitle,
                  subtitle: l10n.stageSubmittedSub,
                  icon: Icons.check_rounded,
                  isLast: false,
                ),
                _buildStepperStage(
                  stageIndex: 1,
                  currentStage: stage,
                  title: l10n.stageReviewTitle,
                  subtitle: l10n.stageReviewSub,
                  icon: Icons.search_rounded,
                  isLast: false,
                ),
                _buildStepperStage(
                  stageIndex: 2,
                  currentStage: stage,
                  title: l10n.stageExpertTitle,
                  subtitle: l10n.stageExpertSub,
                  icon: Icons.person_rounded,
                  isLast: false,
                ),
                _buildStepperStage(
                  stageIndex: 3,
                  currentStage: stage,
                  title: l10n.stageReadyTitle,
                  subtitle: l10n.stageReadySub,
                  icon: Icons.agriculture_rounded,
                  isLast: false,
                ),
                _buildStepperStage(
                  stageIndex: 4,
                  currentStage: stage,
                  title: l10n.stageCompletedTitle,
                  subtitle: l10n.stageCompletedSub,
                  icon: Icons.task_alt_rounded,
                  isLast: true,
                ),
              ],
            ),
          ),

          const SizedBox(height: 24),

          // Submission Summary Card (the request as the server holds it)
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFFE9E8E1)),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x0F6D4E45),
                  blurRadius: 10,
                  offset: Offset(0, 3),
                ),
              ],
            ),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    width: 80,
                    height: 80,
                    color: const Color(0xFFE8F5E9),
                    child: const Icon(Icons.agriculture_rounded, size: 40, color: AppColors.primary),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l10n.submissionSummary,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 6),
                      _summaryRow(Icons.tag_rounded, '${l10n.requestNo} #${request.shortId}'),
                      if (request.landSize.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        _summaryRow(Icons.straighten_rounded, '${l10n.landSizeLabel}: ${request.landSize}'),
                      ],
                      if (submitted != null) ...[
                        const SizedBox(height: 4),
                        _summaryRow(Icons.calendar_today_rounded, '${l10n.submittedOn}: ${DateFormat('d MMM y').format(submitted)}'),
                      ],
                      if (request.expertName != null) ...[
                        const SizedBox(height: 4),
                        _summaryRow(Icons.person_rounded, request.expertName!),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 24),

          // Action Buttons
          if (request.hasPlan) ...[
            SizedBox(
              width: double.infinity,
              height: 58,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  elevation: 2,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                ),
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => const OrchardPlanReportScreen()),
                  );
                },
                icon: const Icon(Icons.description_rounded, size: 24),
                label: Text(
                  l10n.viewYourReadyPlan,
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                ),
              ),
            ),
            const SizedBox(height: 12),
          ],

          SizedBox(
            width: double.infinity,
            height: 56,
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.primary,
                side: const BorderSide(color: AppColors.primary, width: 1.5),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              onPressed: () => context.goNamed(AppRoutes.home),
              child: Text(
                l10n.backToHome,
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
              ),
            ),
          ),
          const SizedBox(height: 24),
        ],
      ),
    );
  }

  Widget _summaryRow(IconData icon, String text) {
    return Row(
      children: [
        Icon(icon, size: 16, color: AppColors.textSecondary),
        const SizedBox(width: 6),
        Expanded(
          child: Text(text, style: const TextStyle(fontSize: 13, color: AppColors.textSecondary)),
        ),
      ],
    );
  }

  Widget _buildStepperStage({
    required int stageIndex,
    required int currentStage,
    required String title,
    required String subtitle,
    required IconData icon,
    required bool isLast,
  }) {
    final isCompleted = currentStage > stageIndex;
    final isActive = currentStage == stageIndex;

    Color iconBg;
    Color iconColor;
    Color titleColor;

    if (isCompleted) {
      iconBg = AppColors.primary;
      iconColor = Colors.white;
      titleColor = AppColors.textPrimary;
    } else if (isActive) {
      iconBg = AppColors.primary;
      iconColor = Colors.white;
      titleColor = AppColors.primary;
    } else {
      iconBg = const Color(0xFFE9E8E1);
      iconColor = const Color(0xFF707A6C);
      titleColor = const Color(0xFF707A6C);
    }

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Step Icon + Vertical Line
          Column(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: iconBg,
                  shape: BoxShape.circle,
                  boxShadow: isActive
                      ? [
                          BoxShadow(
                            color: AppColors.primary.withOpacity(0.4),
                            blurRadius: 10,
                            spreadRadius: 2,
                          ),
                        ]
                      : null,
                ),
                child: Icon(
                  isCompleted ? Icons.check_rounded : icon,
                  size: 20,
                  color: iconColor,
                ),
              ),
              if (!isLast)
                Expanded(
                  child: Container(
                    width: 2,
                    margin: const EdgeInsets.symmetric(vertical: 4),
                    color: isCompleted ? AppColors.primary : const Color(0xFFE9E8E1),
                  ),
                ),
            ],
          ),
          const SizedBox(width: 16),

          // Stage Title & Subtitle
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: isActive ? FontWeight.bold : FontWeight.w600,
                      color: titleColor,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: TextStyle(
                      fontSize: 13,
                      color: isActive ? AppColors.textPrimary : AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
