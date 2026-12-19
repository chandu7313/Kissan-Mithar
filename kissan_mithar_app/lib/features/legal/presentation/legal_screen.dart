import 'package:flutter/material.dart';
import '../../../core/constants/app_colors.dart';

class LegalScreen extends StatefulWidget {
  final int initialTabIndex; // 0: Privacy Policy, 1: Terms of Use

  const LegalScreen({
    super.key,
    this.initialTabIndex = 0,
  });

  @override
  State<LegalScreen> createState() => _LegalScreenState();
}

class _LegalScreenState extends State<LegalScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this, initialIndex: widget.initialTabIndex);
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text(
          'Legal & Privacy Policy',
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
        ),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        elevation: 0,
        bottom: TabBar(
          controller: _tabController,
          indicatorColor: AppColors.accentSunGold,
          indicatorWeight: 3,
          labelColor: Colors.white,
          unselectedLabelColor: Colors.white70,
          labelStyle: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
          tabs: const [
            Tab(text: 'Privacy Policy'),
            Tab(text: 'Terms of Use'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabController,
        children: [
          _buildPrivacyPolicyTab(),
          _buildTermsOfUseTab(),
        ],
      ),
    );
  }

  Widget _buildPrivacyPolicyTab() {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _buildHeroCard(
            icon: Icons.shield_outlined,
            title: 'Your Farm Data is Protected',
            subtitle: 'Kissan Mithar is committed to farmer confidentiality. We do not sell your personal or farm data or show third-party ads.',
          ),
          const SizedBox(height: 16),
          _buildSectionTitle('1. Information We Collect'),
          _buildBodyText(
            '• Phone Number & Name: For OTP login (via Fast2SMS), consultation coordination, and voice greeting.\n'
            '• Village & GPS Coordinates (Optional): Foreground GPS is collected only when you tap location features to resolve your village/mandal/district (Google Geocoding), show weather (Open-Meteo), or map your farm.\n'
            '• Land, Crop & Produce Photos: Uploaded to Cloudinary and analyzed by certified agronomists or our self-hosted KM 360 leaf disease model.\n'
            '• Voice Audio & Chat Queries: Processed via on-device speech or backend Gemini/Groq services to transcribe voice and reply in your language; personal name greetings are stored privately in AWS S3 (auto-expired after 180 days or removed on deletion).\n'
            '• Device & Session Metadata: Login timestamps, IP address, User-Agent, and platform recorded to secure your session.',
          ),
          const SizedBox(height: 16),
          _buildSectionTitle('2. How We Use Your Data'),
          _buildBodyText(
            'Your data is used to deliver Orchard Plans, Farm Records, Soil/Fertilizer and Disease guidance, Weather forecasts, KM 360 AI replies, Expert Consultations, and Agri Bazaar coordination. We do not use third-party advertising SDKs or crash trackers.',
          ),
          const SizedBox(height: 16),
          _buildSectionTitle('3. Security & Cloud Storage'),
          _buildBodyText(
            'All API communications are encrypted via HTTPS/TLS, and authentication tokens are encrypted on your device using Android Keystore. Data is hosted on Amazon Web Services, PostgreSQL, and Cloudinary.',
          ),
          const SizedBox(height: 16),
          _buildSectionTitle('4. Farmer Rights & Account Deletion'),
          _buildBodyText(
            'You may permanently delete your account and associated personal data inside the app via Profile > Settings > Delete Account (OTP-verified), or online without reinstalling at https://kissanmithar.com/delete-account, or by contacting info@kissanmithar.com. Redacted non-identifying security logs expire within 90 days; statutory financial records (if any) are retained where required by law.',
          ),
          const SizedBox(height: 24),
          _buildFooterContact(),
        ],
      ),
    );
  }

  Widget _buildTermsOfUseTab() {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16.0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _buildHeroCard(
            icon: Icons.gavel_outlined,
            title: 'Terms of Use & Agronomic Advisory',
            subtitle: 'Guidelines governing the Kissan Mithar agricultural platform (for review by counsel).',
          ),
          const SizedBox(height: 16),
          _buildSectionTitle('1. Agronomy & Advisory Disclaimer'),
          _buildBodyText(
            'Crop plans, fertilizer dosages, KM 360 AI replies, and pest management schedules provided by Kissan Mithar are advisory guidance only. Actual crop yields vary with weather, water, soil, and input quality. Always follow approved product labels and confirm major decisions with an agricultural expert.',
          ),
          const SizedBox(height: 16),
          _buildSectionTitle('2. Expert Consultations'),
          _buildBodyText(
            'Consultation sessions (Voice/Video) are intended for professional agricultural guidance. Respectful communication is required during all interactions with agronomists.',
          ),
          const SizedBox(height: 16),
          _buildSectionTitle('3. Subsidies & Government Schemes'),
          _buildBodyText(
            'Information regarding MIDH, PMKSY, and state horticulture subsidies is compiled from official government portals for farmer awareness. Final subsidy approval rests with respective state agriculture departments.',
          ),
          const SizedBox(height: 24),
          _buildFooterContact(),
        ],
      ),
    );
  }

  Widget _buildHeroCard({required IconData icon, required String title, required String subtitle}) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFFE8F5E9),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFA5D6A7)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: AppColors.primary, size: 28),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.textPrimary),
                ),
                const SizedBox(height: 4),
                Text(
                  subtitle,
                  style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSectionTitle(String text) {
    return Text(
      text,
      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: AppColors.primary),
    );
  }

  Widget _buildBodyText(String text) {
    return Padding(
      padding: const EdgeInsets.only(top: 6.0),
      child: Text(
        text,
        style: const TextStyle(fontSize: 13, height: 1.5, color: AppColors.textPrimary),
      ),
    );
  }

  Widget _buildFooterContact() {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.grey.shade300),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: const [
          Text('Support: info@kissanmithar.com', style: TextStyle(fontSize: 12, color: AppColors.textSecondary)),
          Text('v1.0.0 Release', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.primary)),
        ],
      ),
    );
  }
}
