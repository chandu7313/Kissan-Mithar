import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/localization/app_language.dart';
import '../../../../shared/widgets/privacy_disclosure_dialog.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../onboarding/presentation/location_strings.dart';
import '../../providers/profile_provider.dart';
import '../../../../l10n/app_localizations.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  final ImagePicker _imagePicker = ImagePicker();

  // ─── Photo Picker Bottom Sheet ───
  void _showPhotoPickerSheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        padding: const EdgeInsets.all(24),
        decoration: const BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: const Color(0xFFD0D7D0),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(height: 20),
            const Text(
              'Update Profile Photo',
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w800,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 20),
            _buildPhotoOptionTile(
              icon: Icons.camera_alt_rounded,
              iconBg: const Color(0xFFE8F5E9),
              iconColor: const Color(0xFF2E7D32),
              title: 'Take a Photo',
              subtitle: 'Use your camera to capture a new photo',
              onTap: () {
                Navigator.pop(ctx);
                _pickImage(ImageSource.camera);
              },
            ),
            const SizedBox(height: 12),
            _buildPhotoOptionTile(
              icon: Icons.photo_library_rounded,
              iconBg: const Color(0xFFE3F2FD),
              iconColor: const Color(0xFF1565C0),
              title: 'Choose from Gallery',
              subtitle: 'Select an existing photo from your device',
              onTap: () {
                Navigator.pop(ctx);
                _pickImage(ImageSource.gallery);
              },
            ),
            if (ref.read(profileProvider).photoUrl != null) ...[
              const SizedBox(height: 12),
              _buildPhotoOptionTile(
                icon: Icons.delete_outline_rounded,
                iconBg: const Color(0xFFFFEBEE),
                iconColor: const Color(0xFFC62828),
                title: 'Remove Photo',
                subtitle: 'Reset to default avatar',
                onTap: () {
                  Navigator.pop(ctx);
                  ref.read(profileProvider.notifier).removeProfilePhoto();
                },
              ),
            ],
            const SizedBox(height: 16),
          ],
        ),
      ),
    );
  }

  Widget _buildPhotoOptionTile({
    required IconData icon,
    required Color iconBg,
    required Color iconColor,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: const Color(0xFFE8ECE8)),
          ),
          child: Row(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: iconBg,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(icon, color: iconColor, size: 24),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right_rounded,
                  color: AppColors.textSecondary, size: 22),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _pickImage(ImageSource source) async {
    if (source == ImageSource.camera) {
      final allowed = await PrivacyDisclosureDialog.ensureCameraConsent(
        context,
        langCode: ref.read(languageNotifierProvider).code,
      );
      if (!allowed || !mounted) return;
    }
    try {
      final XFile? picked = await _imagePicker.pickImage(
        source: source,
        maxWidth: 800,
        maxHeight: 800,
        imageQuality: 85,
      );

      if (picked != null) {
        await ref
            .read(profileProvider.notifier)
            .updateProfilePhoto(picked.path);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: const Text('Could not access camera or gallery'),
            backgroundColor: const Color(0xFFC62828),
            behavior: SnackBarBehavior.floating,
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
        );
      }
    }
  }

  // ─── Edit Profile Bottom Sheet ───
  void _showEditProfileSheet() {
    final profile = ref.read(profileProvider).profile;
    final nameCtrl = TextEditingController(text: profile.name);
    final landCtrl = TextEditingController(
        text: profile.landAcres > 0 ? profile.landAcres.toStringAsFixed(1) : '');
    final cropCtrl = TextEditingController(text: profile.primaryCrop);

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Padding(
        padding:
            EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
        child: Container(
          padding: const EdgeInsets.all(24),
          decoration: const BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                      color: const Color(0xFFD0D7D0),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                const Text(
                  'Edit Farm Profile',
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w800,
                    color: AppColors.textPrimary,
                    letterSpacing: -0.3,
                  ),
                ),
                const SizedBox(height: 20),
                _buildEditField('Full Name', nameCtrl, Icons.person_rounded),
                _buildEditField(
                    'Land Size (Acres)', landCtrl, Icons.landscape_rounded,
                    keyboardType: TextInputType.number),
                _buildEditField(
                    'Primary Crop', cropCtrl, Icons.eco_rounded),
                const SizedBox(height: 20),

                // Save Button
                SizedBox(
                  width: double.infinity,
                  height: 56,
                  child: ElevatedButton(
                    onPressed: () async {
                      final success = await ref
                          .read(profileProvider.notifier)
                          .updateProfile(
                            name: nameCtrl.text.trim(),
                            landAcres: double.tryParse(landCtrl.text) ?? 0.0,
                            primaryCrop: cropCtrl.text.trim(),
                          );
                      if (success && ctx.mounted) {
                        Navigator.pop(ctx);
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content:
                                const Text('Profile updated successfully ✓'),
                            backgroundColor: AppColors.primaryGreen,
                            behavior: SnackBarBehavior.floating,
                            shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12)),
                          ),
                        );
                      }
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF1B6327),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                    child: const Text(
                      'Save Changes',
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildEditField(
    String label,
    TextEditingController controller,
    IconData icon, {
    TextInputType keyboardType = TextInputType.text,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: TextField(
        controller: controller,
        keyboardType: keyboardType,
        style: const TextStyle(
          fontSize: 16,
          fontWeight: FontWeight.w600,
          color: AppColors.textPrimary,
        ),
        decoration: InputDecoration(
          labelText: label,
          labelStyle: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
            color: AppColors.textSecondary,
          ),
          prefixIcon: Icon(icon, color: const Color(0xFF236B28), size: 22),
          filled: true,
          fillColor: const Color(0xFFF5F7F5),
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(14),
            borderSide: const BorderSide(color: Color(0xFFE0E4E0)),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(14),
            borderSide: const BorderSide(color: Color(0xFFE0E4E0)),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(14),
            borderSide:
                const BorderSide(color: Color(0xFF236B28), width: 1.5),
          ),
          contentPadding:
              const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        ),
      ),
    );
  }

  // ─── Language Preference Chip ───
  Widget _buildLanguageChip(AppLanguage lang, String currentCode) {
    final isSelected = currentCode == lang.code;

    return InkWell(
      onTap: () {
        ref.read(profileProvider.notifier).setLanguage(lang);
      },
      borderRadius: BorderRadius.circular(24),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
        decoration: BoxDecoration(
          color: isSelected ? const Color(0xFF236B28) : AppColors.surface,
          borderRadius: BorderRadius.circular(24),
          border: Border.all(
            color: isSelected
                ? const Color(0xFF236B28)
                : const Color(0xFFD0D7D0),
            width: 1.3,
          ),
          boxShadow: isSelected
              ? [
                  BoxShadow(
                    color: const Color(0xFF236B28).withAlpha(30),
                    blurRadius: 8,
                    offset: const Offset(0, 3),
                  )
                ]
              : null,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (isSelected) ...[
              const Icon(Icons.check_rounded, color: Colors.white, size: 18),
              const SizedBox(width: 6),
            ],
            Text(
              lang.nativeLabel,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: isSelected ? Colors.white : AppColors.textPrimary,
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ─── Logout Confirmation Dialog ───
  void _showLogoutConfirmation(AppLocalizations l10n) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Row(
          children: [
            const Icon(Icons.logout_rounded, color: Color(0xFFC62828), size: 24),
            const SizedBox(width: 10),
            Text(
              l10n.logout,
              style: const TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w800,
                color: AppColors.textPrimary,
              ),
            ),
          ],
        ),
        content: Text(
          l10n.logoutConfirmationDesc,
          style: const TextStyle(
            fontSize: 15,
            color: AppColors.textSecondary,
            height: 1.4,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(
              l10n.cancel,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          ElevatedButton(
            onPressed: () async {
              Navigator.pop(ctx);
              await ref.read(profileProvider.notifier).logout();
              await ref.read(authProvider.notifier).logout();
              if (mounted) {
                context.go('/language');
              }
            },
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFFC62828),
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12)),
              padding:
                  const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
            ),
            child: Text(
              l10n.yesLogout,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: Colors.white,
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ─── Settings Bottom Sheet ───
  void _showSettingsSheet(AppLocalizations l10n) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        padding: const EdgeInsets.all(24),
        decoration: const BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        child: SingleChildScrollView(
          child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: const Color(0xFFD0D7D0),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 16),
            Text(
              l10n.settings,
              style: const TextStyle(
                fontSize: 22,
                fontWeight: FontWeight.w800,
                color: AppColors.textPrimary,
                letterSpacing: -0.3,
              ),
            ),
            const SizedBox(height: 20),
            _buildSettingsRow(
                Icons.sync_rounded, l10n.offlineSync, l10n.lastSynced),
            const SizedBox(height: 14),
            _buildSettingsRow(Icons.storage_rounded, l10n.cacheStorage,
                l10n.cacheUsed),
            const SizedBox(height: 14),
            _buildSettingsRow(Icons.info_outline_rounded, l10n.appVersion,
                'v1.0.0'),
            const SizedBox(height: 14),
            _buildSettingsRow(
              Icons.shield_outlined,
              l10n.privacyPolicyTerms,
              'View our data protection terms',
              onTap: () {
                Navigator.pop(ctx);
                context.push('/legal');
              },
            ),
            if ((ref.read(authProvider).role ?? '').toUpperCase() == 'EXPERT' ||
                (ref.read(authProvider).role ?? '').toUpperCase() == 'ADMIN') ...[
              const SizedBox(height: 14),
              _buildSettingsRow(
                Icons.admin_panel_settings_rounded,
                'Expert Dashboard',
                'View all consultations and plans',
                onTap: () {
                  Navigator.pop(ctx);
                  context.push('/expert-portal');
                },
              ),
            ],
            const SizedBox(height: 14),
            _buildSettingsRow(
              Icons.delete_forever_rounded,
              _deleteLabel(ref.read(languageNotifierProvider).code, 'menuTitle'),
              _deleteLabel(ref.read(languageNotifierProvider).code, 'menuSubtitle'),
              onTap: () {
                Navigator.pop(ctx);
                _showDeleteAccountDialog();
              },
            ),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              height: 50,
              child: OutlinedButton(
                onPressed: () async {
                  final messenger = ScaffoldMessenger.of(context);
                  Navigator.pop(ctx);
                  await ref.read(profileProvider.notifier).clearLocalCache();
                  messenger.showSnackBar(
                    SnackBar(
                      content: const Text('Cache cleared successfully'),
                      backgroundColor: AppColors.primaryGreen,
                      behavior: SnackBarBehavior.floating,
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12)),
                    ),
                  );
                },
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: Color(0xFFC62828)),
                  shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14)),
                ),
                child: Text(
                  l10n.clearAllCache,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFFC62828),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],
        ),
        ),
      ),
    );
  }

  void _showDeleteAccountDialog() {
    final code = ref.read(languageNotifierProvider).code;
    final otpCtrl = TextEditingController();
    final reasonCtrl = TextEditingController();
    var otpSent = false;
    var acknowledged = false;
    var busy = false;
    String? errText;

    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          title: Row(
            children: [
              const Icon(Icons.warning_amber_rounded, color: Color(0xFFC62828)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  _deleteLabel(code, 'dialogTitle'),
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _deleteLabel(code, 'dialogBody'),
                  style: const TextStyle(fontSize: 13.5, height: 1.45, color: AppColors.textSecondary),
                ),
                const SizedBox(height: 12),
                if (!otpSent) ...[
                  TextField(
                    controller: reasonCtrl,
                    maxLength: 200,
                    decoration: InputDecoration(
                      labelText: _deleteLabel(code, 'reasonLabel'),
                      border: const OutlineInputBorder(),
                    ),
                  ),
                ] else ...[
                  Text(
                    _deleteLabel(code, 'otpPrompt'),
                    style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: otpCtrl,
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    decoration: InputDecoration(
                      labelText: _deleteLabel(code, 'otpHint'),
                      border: const OutlineInputBorder(),
                    ),
                  ),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: acknowledged,
                    controlAffinity: ListTileControlAffinity.leading,
                    onChanged: busy
                        ? null
                        : (v) => setDialogState(() => acknowledged = v ?? false),
                    title: Text(
                      _deleteLabel(code, 'confirmCheckbox'),
                      style: const TextStyle(fontSize: 12.5),
                    ),
                  ),
                ],
                if (errText != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    errText!,
                    style: const TextStyle(color: Color(0xFFC62828), fontSize: 12.5, fontWeight: FontWeight.w600),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: busy ? null : () => Navigator.of(dialogCtx).pop(),
              child: Text(_deleteLabel(code, 'cancel')),
            ),
            if (!otpSent)
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFC62828),
                  foregroundColor: Colors.white,
                ),
                onPressed: busy
                    ? null
                    : () async {
                        setDialogState(() {
                          busy = true;
                          errText = null;
                        });
                        try {
                          await ref.read(profileProvider.notifier).sendAccountDeletionOtp();
                          setDialogState(() {
                            otpSent = true;
                            busy = false;
                          });
                        } catch (e) {
                          setDialogState(() {
                            busy = false;
                            errText = _deleteLabel(code, 'otpSendFail');
                          });
                        }
                      },
                child: Text(busy ? '...' : _deleteLabel(code, 'sendOtp')),
              )
            else
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFC62828),
                  foregroundColor: Colors.white,
                ),
                onPressed: (busy || !acknowledged)
                    ? null
                    : () async {
                        if (otpCtrl.text.trim().length != 6) {
                          setDialogState(() => errText = _deleteLabel(code, 'otpHint'));
                          return;
                        }
                        setDialogState(() {
                          busy = true;
                          errText = null;
                        });
                        try {
                          await ref.read(profileProvider.notifier).deleteMyAccount(
                                otp: otpCtrl.text.trim(),
                                reason: reasonCtrl.text.trim(),
                              );
                          await ref.read(authProvider.notifier).logout();
                          if (dialogCtx.mounted) Navigator.of(dialogCtx).pop();
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(_deleteLabel(code, 'deletedDone')),
                                backgroundColor: AppColors.primaryGreen,
                              ),
                            );
                            context.go('/language');
                          }
                        } catch (e) {
                          setDialogState(() {
                            busy = false;
                            errText = _deleteLabel(code, 'deleteFail');
                          });
                        }
                      },
                child: Text(busy ? '...' : _deleteLabel(code, 'confirmDelete')),
              ),
          ],
        ),
      ),
    ).whenComplete(() {
      otpCtrl.dispose();
      reasonCtrl.dispose();
    });
  }

  String _deleteLabel(String code, String key) {
    const strings = {
      'en': {
        'menuTitle': 'Delete Account',
        'menuSubtitle': 'Permanently delete your account & farm data',
        'dialogTitle': 'Delete Account Permanently',
        'dialogBody':
            'This permanently deletes your Kissan Mithar profile, farm records, KM 360 AI conversations, voice clips, photos, and service requests. Redacted security logs expire after 90 days; statutory commerce records (if any) may be held for legal review.',
        'reasonLabel': 'Reason (optional)',
        'sendOtp': 'Send Verification OTP',
        'otpPrompt': 'Enter the 6-digit OTP sent to your registered mobile number:',
        'otpHint': 'Enter 6-digit OTP',
        'confirmCheckbox': 'I understand this permanently deletes my account and cannot be undone.',
        'confirmDelete': 'Permanently Delete',
        'cancel': 'Cancel',
        'otpSendFail': 'Could not send OTP. Please try again.',
        'deleteFail': 'Invalid OTP or deletion failed. Contact info@kissanmithar.com.',
        'deletedDone': 'Your Kissan Mithar account has been deleted.',
      },
      'te': {
        'menuTitle': 'ఖాతాను తొలగించండి',
        'menuSubtitle': 'మీ ఖాతా & పొలం వివరాలను శాశ్వతంగా తొలగించండి',
        'dialogTitle': 'ఖాతాను శాశ్వతంగా తొలగించాలా?',
        'dialogBody':
            'మీ ప్రొఫైల్, పొలం రికార్డులు, KM 360 సంభాషణలు, వాయిస్ క్లిప్‌లు, ఫోటోలు మరియు సేవా అభ్యర్థనలు శాశ్వతంగా తొలగించబడతాయి.',
        'reasonLabel': 'కారణం (ఐచ్ఛికం)',
        'sendOtp': 'OTP పంపండి',
        'otpPrompt': 'మీ మొబైల్ నంబర్‌కు వచ్చిన 6-అంకెల OTP నమోదు చేయండి:',
        'otpHint': '6-అంకెల OTP',
        'confirmCheckbox': 'ఇది నా ఖాతాను శాశ్వతంగా తొలగిస్తుందని నాకు అర్థమైంది.',
        'confirmDelete': 'శాశ్వతంగా తొలగించు',
        'cancel': 'రద్దు చేయండి',
        'otpSendFail': 'OTP పంపలేకపోయాము. మళ్ళీ ప్రయత్నించండి.',
        'deleteFail': 'చెల్లని OTP లేదా తొలగింపు విఫలమైంది. info@kissanmithar.com ను సంప్రదించండి.',
        'deletedDone': 'మీ కిసాన్ మిత్ర్ ఖాతా తొలగించబడింది.',
      },
      'hi': {
        'menuTitle': 'खाता हटाएं',
        'menuSubtitle': 'अपना खाता और खेत का डेटा स्थायी रूप से हटाएं',
        'dialogTitle': 'खाता स्थायी रूप से हटाएं?',
        'dialogBody':
            'यह आपकी किसान मिथर प्रोफ़ाइल, खेत रिकॉर्ड, KM 360 चैट, वॉइस क्लिप, फोटो और सेवा अनुरोधों को स्थायी रूप से हटा देगा।',
        'reasonLabel': 'कारण (वैकल्पिक)',
        'sendOtp': 'OTP भेजें',
        'otpPrompt': 'आपके पंजीकृत मोबाइल नंबर पर भेजा गया 6-अंकीय OTP दर्ज करें:',
        'otpHint': '6-अंकीय OTP',
        'confirmCheckbox': 'मैं समझता हूं कि मेरा खाता स्थायी रूप से हटा दिया जाएगा।',
        'confirmDelete': 'स्थायी रूप से हटाएं',
        'cancel': 'रद्द करें',
        'otpSendFail': 'OTP नहीं भेजा जा सका। कृपया पुनः प्रयास करें।',
        'deleteFail': 'अमान्य OTP या हटाने में त्रुटि। info@kissanmithar.com पर संपर्क करें।',
        'deletedDone': 'आपका किसान मिथर खाता हटा दिया गया है।',
      },
      'kn': {
        'menuTitle': 'ಖಾತೆಯನ್ನು ಅಳಿಸಿ',
        'menuSubtitle': 'ನಿಮ್ಮ ಖಾತೆ ಮತ್ತು ಜಮೀನಿನ ಡೇಟಾವನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಿ',
        'dialogTitle': 'ಖಾತೆಯನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸುವುದೇ?',
        'dialogBody':
            'ಇದು ನಿಮ್ಮ ಪ್ರೊಫೈಲ್, ಜಮೀನು ದಾಖಲೆಗಳು, KM 360 ಸಂಭಾಷಣೆಗಳು, ಧ್ವನಿ ಕ್ಲಿಪ್‌ಗಳು, ಫೋಟೋಗಳು ಮತ್ತು ಸೇವಾ ವಿನಂತಿಗಳನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸುತ್ತದೆ.',
        'reasonLabel': 'ಕಾರಣ (ಐಚ್ಛಿಕ)',
        'sendOtp': 'OTP ಕಳುಹಿಸಿ',
        'otpPrompt': 'ನಿಮ್ಮ ನೋಂದಾಯಿತ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಗೆ ಕಳುಹಿಸಿದ 6-ಅಂಕಿಯ OTP ನಮೂದಿಸಿ:',
        'otpHint': '6-ಅಂಕಿಯ OTP',
        'confirmCheckbox': 'ಇದು ನನ್ನ ಖಾತೆಯನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸುತ್ತದೆ ಎಂದು ನಾನು ಅರ್ಥಮಾಡಿಕೊಂಡಿದ್ದೇನೆ.',
        'confirmDelete': 'ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಿ',
        'cancel': 'ರದ್ದುಮಾಡಿ',
        'otpSendFail': 'OTP ಕಳುಹಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        'deleteFail': 'ತಪ್ಪು OTP ಅಥವಾ ಅಳಿಸಲು ವಿಫಲವಾಗಿದೆ. info@kissanmithar.com ಸಂಪರ್ಕಿಸಿ.',
        'deletedDone': 'ನಿಮ್ಮ ಕಿಸಾನ್ ಮಿಥರ್ ಖಾತೆಯನ್ನು ಅಳಿಸಲಾಗಿದೆ.',
      },
    };
    final map = strings[code] ?? strings['en']!;
    return map[key] ?? strings['en']![key] ?? key;
  }

  Widget _buildSettingsRow(IconData icon, String title, String subtitle, {VoidCallback? onTap}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 4.0),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: const BoxDecoration(
                color: Color(0xFFF5F7F5),
                shape: BoxShape.circle,
              ),
              child: Icon(icon, color: const Color(0xFF236B28), size: 22),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
            if (onTap != null)
              const Icon(Icons.chevron_right_rounded, color: AppColors.textSecondary, size: 20),
          ],
        ),
      ),
    );
  }

  // ─── Menu Item Widget ───
  Widget _buildMenuItem({
    required IconData icon,
    required String title,
    required VoidCallback onTap,
    bool isDestructive = false,
    String? badge,
  }) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: isDestructive
                    ? const Color(0xFFFFEBEE)
                    : const Color(0xFFE8F5E9),
                shape: BoxShape.circle,
              ),
              child: Icon(
                icon,
                color: isDestructive
                    ? const Color(0xFFC62828)
                    : const Color(0xFF236B28),
                size: 22,
              ),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Text(
                title,
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                  color: isDestructive
                      ? const Color(0xFFC62828)
                      : AppColors.textPrimary,
                  letterSpacing: -0.2,
                ),
              ),
            ),
            if (badge != null) ...[
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xFFE8F5E9),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  badge,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFF236B28),
                  ),
                ),
              ),
              const SizedBox(width: 8),
            ],
            if (!isDestructive)
              const Icon(
                Icons.chevron_right_rounded,
                color: AppColors.textSecondary,
                size: 24,
              ),
          ],
        ),
      ),
    );
  }

  // ─── Farm Info Stat Chip ───
  Widget _buildFarmInfoChip(IconData icon, String label, String value) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: const Color(0xFFF5F7F5),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE0E4E0)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 18, color: const Color(0xFF236B28)),
          const SizedBox(width: 8),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppColors.textSecondary,
                ),
              ),
              Text(
                value,
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w800,
                  color: AppColors.textPrimary,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(profileProvider);
    final profile = state.profile;
    final l10n = AppLocalizations.of(context)!;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,

        actions: [
          // Edit Profile Fab
          IconButton(
            onPressed: _showEditProfileSheet,
            icon: Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: const Color(0xFFE8F5E9),
                borderRadius: BorderRadius.circular(10),
              ),
              child: const Icon(Icons.edit_rounded,
                  color: Color(0xFF236B28), size: 20),
            ),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(
                  horizontal: 20.0, vertical: 12.0),
              child: Column(
                children: [
                  const SizedBox(height: 8),

                  // ── 1. Profile Avatar with Edit Badge ──
                  Center(
                    child: GestureDetector(
                      onTap: _showPhotoPickerSheet,
                      child: Stack(
                        children: [
                          Container(
                            width: 108,
                            height: 108,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              border:
                                  Border.all(color: Colors.white, width: 3),
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withAlpha(15),
                                  blurRadius: 12,
                                  offset: const Offset(0, 4),
                                ),
                              ],
                              color: const Color(0xFFC8E6C9),
                            ),
                            child: ClipOval(
                              child: state.isUploadingPhoto
                                  ? const Center(
                                      child: CircularProgressIndicator(
                                        color: Color(0xFF236B28),
                                        strokeWidth: 3,
                                      ),
                                    )
                                  : _buildProfileImage(profile.photoUrl),
                            ),
                          ),
                          Positioned(
                            right: 0,
                            bottom: 2,
                            child: Container(
                              width: 32,
                              height: 32,
                              decoration: BoxDecoration(
                                color: const Color(0xFF1B6327),
                                shape: BoxShape.circle,
                                border: Border.all(
                                    color: Colors.white, width: 2),
                              ),
                              child: const Icon(
                                Icons.camera_alt_rounded,
                                color: Colors.white,
                                size: 16,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 14),

                  // ── 2. Farmer Name & Location ──
                  Text(
                    profile.name,
                    style: const TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                      letterSpacing: -0.4,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    profile.phoneNumber,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textSecondary,
                    ),
                  ),

                  const SizedBox(height: 24),

                  // ── 4. Language Preference Card ──
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(18),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withAlpha(6),
                          blurRadius: 14,
                          offset: const Offset(0, 3),
                        ),
                      ],
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.language_rounded,
                                color: Color(0xFF236B28), size: 22),
                            const SizedBox(width: 8),
                            Text(
                              l10n.languagePreference,
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.w800,
                                color: AppColors.textPrimary,
                                letterSpacing: -0.2,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          l10n.changingLanguageUpdatesApp,
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textSecondary,
                          ),
                        ),
                        const SizedBox(height: 16),
                        Wrap(
                          spacing: 10,
                          runSpacing: 10,
                          children: AppLanguage.values.map((lang) {
                            return _buildLanguageChip(
                                lang, profile.languageCode);
                          }).toList(),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 20),

                  // ── 5. Menu Card ──
                  Container(
                    width: double.infinity,
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(18),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withAlpha(6),
                          blurRadius: 14,
                          offset: const Offset(0, 3),
                        ),
                      ],
                    ),
                    child: Column(
                      children: [
                        _buildMenuItem(
                          icon: Icons.park_rounded,
                          title: l10n.savedOrchardPlans,
                          badge: '1',
                          onTap: () => context.go('/activity'),
                        ),
                        const Divider(
                            color: AppColors.borderSubtle, height: 1),
                        _buildMenuItem(
                          icon: Icons.phone_rounded,
                          title: l10n.callHistory,
                          onTap: () =>
                              context.push('/consultation/history'),
                        ),
                        const Divider(
                            color: AppColors.borderSubtle, height: 1),
                        _buildMenuItem(
                          icon: Icons.file_download_outlined,
                          title: l10n.downloads,
                          badge: '3',
                          onTap: () =>
                              context.push('/profile/downloads'),
                        ),
                        const Divider(
                            color: AppColors.borderSubtle, height: 1),
                        _buildMenuItem(
                          icon: Icons.edit_location_alt_rounded,
                          title: locText('changeLocation', ref.read(languageNotifierProvider).code),
                          onTap: () async {
                            final changed = await context.push<bool>('/profile/location');
                            if (changed == true) await ref.read(profileProvider.notifier).fetchProfile();
                          },
                        ),
                        const Divider(
                            color: AppColors.borderSubtle, height: 1),
                        _buildMenuItem(
                          icon: Icons.settings_outlined,
                          title: l10n.settings,
                          onTap: () => _showSettingsSheet(l10n),
                        ),
                        const Divider(
                            color: AppColors.borderSubtle, height: 1),
                        _buildMenuItem(
                          icon: Icons.logout_rounded,
                          title: l10n.logout,
                          isDestructive: true,
                          onTap: () => _showLogoutConfirmation(l10n),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 24),

                  // ── 6. App Version Footer ──
                  const Text(
                    'v1.0.0',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Made for Indian Farmers',
                    style: TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                  ),

                  const SizedBox(height: 32),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildProfileImage(String? photoUrl) {
    if (photoUrl != null && photoUrl.isNotEmpty) {
      if (photoUrl.startsWith('http')) {
        return Image.network(
          photoUrl,
          fit: BoxFit.cover,
          errorBuilder: (context, error, stack) => _defaultAvatarIcon(),
        );
      } else {
        final file = File(photoUrl);
        if (file.existsSync()) {
          return Image.file(file, fit: BoxFit.cover);
        }
      }
    }

    // Try to load the app logo, or default to icon
    return Image.asset(
      'assets/images/profile-image.png',
      fit: BoxFit.cover,
      errorBuilder: (context, error, stack) => _defaultAvatarIcon(),
    );
  }

  Widget _defaultAvatarIcon() {
    return const Icon(
      Icons.person_rounded,
      size: 64,
      color: Color(0xFF236B28),
    );
  }
}
