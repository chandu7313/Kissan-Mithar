import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../shared/widgets/farmer_app_bar.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../core/routing/app_router.dart';
import '../../providers/my_orchard_requests_provider.dart';
import 'plan_tracker_screen.dart';

/// The expert's finished Crop and Orchard plan for the farmer's latest request, exactly as delivered.
/// Nothing here is a placeholder: if no plan has been delivered, the screen says so.
class OrchardPlanReportScreen extends ConsumerWidget {
  const OrchardPlanReportScreen({super.key});

  static String _rupees(double amount) =>
      NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0).format(amount);

  void _sharePlan(OrchardPlanReport report) {
    Share.share(
      [
        '🌾 Kisan Mithar Crop & Orchard Plan',
        if (report.varieties.isNotEmpty) '🌱 Recommended: ${report.varieties.map((v) => v.label).join(', ')}',
        if (report.estimatedBudget > 0) '💰 Estimated Cost: ${_rupees(report.estimatedBudget)}',
        if (report.implementationTimeline != null) '📅 Timeline: ${report.implementationTimeline}',
        if (report.projectedRoi != null) '📈 Expected ROI: ${report.projectedRoi}',
        '',
        'Designed with expert agronomy guidance on Kisan Mithar app.',
      ].join('\n'),
      subject: 'Kisan Mithar - Crop & Orchard Plan',
    );
  }

  Future<void> _openPdf(BuildContext context, String url) async {
    final failed = AppLocalizations.of(context)!.planLoadFailed;
    final messenger = ScaffoldMessenger.of(context);
    final opened = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication).catchError((_) => false);
    if (!opened) messenger.showSnackBar(SnackBar(content: Text(failed)));
  }

  void _showFullReportModal(BuildContext context, OrchardPlanReport report) {
    final sections = <(String, IconData, String)>[
      if (report.summary.isNotEmpty) ('Summary', Icons.description_rounded, report.summary),
      if (report.varieties.isNotEmpty)
        (
          'Recommended Varieties',
          Icons.park_rounded,
          report.varieties
              .map((v) => [
                    v.label,
                    if (v.plantingSeason.isNotEmpty) 'Plant in ${v.plantingSeason}',
                    if (v.yieldPerAcre.isNotEmpty) 'Yield per acre: ${v.yieldPerAcre}',
                  ].join(' • '))
              .join('\n'),
        ),
      if (report.totalPlants != null || report.rowSpacingMeters != null || report.plantSpacingMeters != null)
        (
          'Plantation Layout',
          Icons.grid_view_rounded,
          [
            if (report.rowSpacingMeters != null) 'Row spacing: ${report.rowSpacingMeters} m',
            if (report.plantSpacingMeters != null) 'Plant spacing: ${report.plantSpacingMeters} m',
            if (report.totalPlants != null) 'Plants needed: ${report.totalPlants}',
          ].join('\n'),
        ),
      if (report.soilTreatment.isNotEmpty) ('Soil Treatment', Icons.terrain_rounded, report.soilTreatment),
      if (report.waterRequirement.isNotEmpty) ('Water Management', Icons.water_drop_rounded, report.waterRequirement),
      if (report.fertilizerSchedule != null) ('Fertilizer Schedule', Icons.science_rounded, report.fertilizerSchedule!),
      if (report.pestControl.isNotEmpty) ('Pest Control', Icons.bug_report_rounded, report.pestControl),
      if (report.implementationTimeline != null) ('Implementation Timeline', Icons.calendar_month_rounded, report.implementationTimeline!),
      if (report.maintenanceCalendar != null) ('Maintenance Calendar', Icons.event_note_rounded, report.maintenanceCalendar!),
      if (report.governmentSchemes != null) ('Government Schemes', Icons.account_balance_rounded, report.governmentSchemes!),
    ];

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        height: MediaQuery.of(context).size.height * 0.85,
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        child: Column(
          children: [
            Container(
              margin: const EdgeInsets.only(top: 12, bottom: 8),
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: Colors.grey.shade300,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Comprehensive Agronomy Report',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.pop(ctx),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  for (final section in sections) ...[
                    _buildReportSection(title: section.$1, icon: section.$2, content: section.$3),
                    const SizedBox(height: 16),
                  ],
                  const SizedBox(height: 8),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildReportSection({required String title, required IconData icon, required String content}) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFFBF9F2),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE9E8E1)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, color: AppColors.primary, size: 22),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: AppColors.textPrimary),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            content,
            style: const TextStyle(fontSize: 14, color: AppColors.textSecondary, height: 1.45),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final requests = ref.watch(myOrchardRequestsProvider);

    void back() {
      if (context.canPop()) {
        context.pop();
      } else {
        context.go('/home');
      }
    }

    Widget shell(Widget child) => Scaffold(
          backgroundColor: const Color(0xFFFBF9F2),
          appBar: FarmerAppBar(showBrandTitle: false, showTractorIcon: false, onBackTap: back),
          body: SafeArea(child: child),
        );

    return requests.when(
      loading: () => shell(const Center(child: CircularProgressIndicator())),
      error: (_, _) => shell(_message(
        context,
        text: l10n.planLoadFailed,
        action: OutlinedButton(
          onPressed: () => ref.invalidate(myOrchardRequestsProvider),
          child: Text(l10n.planTryAgain),
        ),
      )),
      data: (list) {
        if (list.isEmpty) return shell(_message(context, text: l10n.orchardNoRequestYet));
        final delivered = list.where((r) => r.hasPlan);
        if (delivered.isEmpty) {
          // A request exists but the expert has not delivered the plan yet.
          return shell(_message(
            context,
            title: l10n.planNotReadyTitle,
            text: l10n.planNotReadyBody,
            action: OutlinedButton(
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PlanTrackerScreen())),
              child: Text(l10n.planStatus),
            ),
          ));
        }
        return shell(_buildReport(context, delivered.first.report!));
      },
    );
  }

  Widget _message(BuildContext context, {String? title, required String text, Widget? action}) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (title != null) ...[
              Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: AppColors.textPrimary)),
              const SizedBox(height: 8),
            ],
            Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, color: AppColors.textSecondary)),
            if (action != null) ...[const SizedBox(height: 16), action],
            const SizedBox(height: 8),
            TextButton(
              onPressed: () => context.go('/home'),
              child: Text(AppLocalizations.of(context)!.backToHome),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildReport(BuildContext context, OrchardPlanReport report) {
    final l10n = AppLocalizations.of(context)!;
    final tiles = <Widget>[
      if (report.estimatedBudget > 0)
        _buildStatTile(
          icon: Icons.currency_rupee_rounded,
          iconColor: const Color(0xFF5D4037),
          label: 'Estimated Cost',
          value: _rupees(report.estimatedBudget),
        ),
      if (report.implementationTimeline != null)
        _buildStatTile(
          icon: Icons.calendar_month_rounded,
          iconColor: const Color(0xFF0288D1),
          label: 'Timeline',
          value: report.implementationTimeline!,
        ),
      if (report.projectedRoi != null)
        _buildStatTile(
          icon: Icons.trending_up_rounded,
          iconColor: AppColors.primary,
          label: 'Annual ROI',
          value: report.projectedRoi!,
        ),
      if (report.totalPlants != null)
        _buildStatTile(
          icon: Icons.eco_rounded,
          iconColor: AppColors.primary,
          label: l10n.planPlantsNeeded,
          value: '${report.totalPlants}',
          isHighlight: true,
        ),
    ];

    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          // Header Section with Badge
          Container(
            width: 72,
            height: 72,
            decoration: const BoxDecoration(
              color: AppColors.primary,
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.military_tech_rounded,
              color: Colors.white,
              size: 44,
            ),
          ),
          const SizedBox(height: 16),
          const Text(
            'Your Plan is Ready!',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 26,
              fontWeight: FontWeight.bold,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Here is the customized orchard plan based on your farm\'s data.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 15, color: AppColors.textSecondary),
          ),
          const SizedBox(height: 24),

          // Summary Card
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
                // Recommended Orchard Heading
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFFE0B2),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(Icons.park_rounded, color: Color(0xFFE65100), size: 30),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'RECOMMENDED ORCHARD',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                              color: AppColors.textSecondary,
                              letterSpacing: 0.8,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            report.varieties.isEmpty ? report.summary : report.varieties.map((v) => v.label).join(', '),
                            maxLines: 3,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.bold,
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),

                if (tiles.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  const Divider(color: Color(0xFFE9E8E1)),
                  const SizedBox(height: 16),
                  for (var i = 0; i < tiles.length; i += 2) ...[
                    Row(
                      children: [
                        Expanded(child: tiles[i]),
                        const SizedBox(width: 12),
                        Expanded(child: i + 1 < tiles.length ? tiles[i + 1] : const SizedBox.shrink()),
                      ],
                    ),
                    if (i + 2 < tiles.length) const SizedBox(height: 12),
                  ],
                ],
              ],
            ),
          ),

          const SizedBox(height: 24),

          // Primary Action: View Full Report
          SizedBox(
            width: double.infinity,
            height: 64,
            child: ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                elevation: 2,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              onPressed: () => _showFullReportModal(context, report),
              icon: const Icon(Icons.description_rounded, size: 24),
              label: const Text(
                'View Full Report',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
            ),
          ),

          const SizedBox(height: 14),

          // Secondary Action Buttons: Download (only when the expert attached a PDF) & Share
          Row(
            children: [
              if (report.pdfUrl != null) ...[
                Expanded(
                  child: SizedBox(
                    height: 56,
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFF5D4037),
                        side: const BorderSide(color: Color(0xFF5D4037), width: 1.5),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      onPressed: () => _openPdf(context, report.pdfUrl!),
                      icon: const Icon(Icons.download_rounded, size: 22),
                      label: const Text(
                        'Download',
                        style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
              ],
              Expanded(
                child: SizedBox(
                  height: 56,
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFF5D4037),
                      side: const BorderSide(color: Color(0xFF5D4037), width: 1.5),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    onPressed: () => _sharePlan(report),
                    icon: const Icon(Icons.share_rounded, size: 22),
                    label: const Text(
                      'Share',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                    ),
                  ),
                ),
              ),
            ],
          ),

          const SizedBox(height: 16),

          TextButton.icon(
            onPressed: () => context.goNamed(AppRoutes.home),
            icon: const Icon(Icons.home_rounded, color: AppColors.primary),
            label: const Text(
              'Back to Home Dashboard',
              style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.bold, fontSize: 16),
            ),
          ),

          const SizedBox(height: 20),
        ],
      ),
    );
  }

  Widget _buildStatTile({
    required IconData icon,
    required Color iconColor,
    required String label,
    required String value,
    bool isHighlight = false,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFF5F4ED),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: iconColor),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  label,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.textSecondary),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            value,
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.bold,
              color: isHighlight ? AppColors.primary : AppColors.textPrimary,
            ),
          ),
        ],
      ),
    );
  }
}
