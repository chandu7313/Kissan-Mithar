import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../core/constants/app_colors.dart';

enum PrivacyDisclosureType { location, microphone, camera }

/// Localized pre-permission disclosure dialog shown before triggering sensitive
/// Android runtime permissions (Location, Microphone, Camera).
class PrivacyDisclosureDialog {
  PrivacyDisclosureDialog._();

  static String _prefKey(PrivacyDisclosureType type) =>
      'km_disclosure_ack_${type.name}';

  static Future<bool> ensureLocationConsent(
    BuildContext context, {
    required String langCode,
  }) async {
    try {
      final perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.whileInUse ||
          perm == LocationPermission.always) {
        return true;
      }
    } catch (_) {}
    if (!context.mounted) return false;
    return _showIfNeeded(context, PrivacyDisclosureType.location, langCode);
  }

  static Future<bool> ensureMicrophoneConsent(
    BuildContext context, {
    required String langCode,
  }) async {
    try {
      if (await Permission.microphone.isGranted) {
        return true;
      }
    } catch (_) {}
    if (!context.mounted) return false;
    return _showIfNeeded(context, PrivacyDisclosureType.microphone, langCode);
  }

  static Future<bool> ensureCameraConsent(
    BuildContext context, {
    required String langCode,
  }) async {
    try {
      if (await Permission.camera.isGranted) {
        return true;
      }
    } catch (_) {}
    if (!context.mounted) return false;
    return _showIfNeeded(context, PrivacyDisclosureType.camera, langCode);
  }

  static Future<bool> _showIfNeeded(
    BuildContext context,
    PrivacyDisclosureType type,
    String langCode,
  ) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.getBool(_prefKey(type)) == true) {
        return true;
      }
    } catch (_) {}

    if (!context.mounted) return false;
    final copy = _copyFor(type, langCode);
    final accepted = await showDialog<bool>(
      context: context,
      barrierDismissible: true,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: Row(
          children: [
            Icon(copy.icon, color: AppColors.primaryGreen, size: 24),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                copy.title,
                style: const TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w800,
                  color: AppColors.textPrimary,
                ),
              ),
            ),
          ],
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              copy.body,
              style: const TextStyle(
                fontSize: 14,
                height: 1.45,
                color: AppColors.textSecondary,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              copy.note,
              style: const TextStyle(
                fontSize: 12.5,
                height: 1.4,
                color: AppColors.textMuted,
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(
              copy.skipLabel,
              style: const TextStyle(
                color: AppColors.textSecondary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primaryGreen,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
              ),
            ),
            child: Text(
              copy.allowLabel,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );

    if (accepted == true) {
      try {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool(_prefKey(type), true);
      } catch (_) {}
      return true;
    }
    return false;
  }

  static _DisclosureCopy _copyFor(PrivacyDisclosureType type, String lang) {
    final code = _normalizeLang(lang);
    switch (type) {
      case PrivacyDisclosureType.location:
        return _locationCopy[code]!;
      case PrivacyDisclosureType.microphone:
        return _micCopy[code]!;
      case PrivacyDisclosureType.camera:
        return _cameraCopy[code]!;
    }
  }

  static String _normalizeLang(String lang) {
    if (lang == 'te' || lang == 'hi' || lang == 'kn') return lang;
    return 'en';
  }

  static const Map<String, _DisclosureCopy> _locationCopy = {
    'en': _DisclosureCopy(
      icon: Icons.location_on_outlined,
      title: 'Location Access',
      body:
          'Kissan Mithar uses your foreground location only when you tap location features to identify your village, mandal, and district, show local weather, and map your farm.',
      note:
          'Internet is used to resolve village names and forecasts. You can skip GPS and select your village manually.',
      allowLabel: 'Continue',
      skipLabel: 'Not now',
    ),
    'te': _DisclosureCopy(
      icon: Icons.location_on_outlined,
      title: 'లొకేషన్ అనుమతి',
      body:
          'మీ గ్రామం, మండలం, జిల్లా గుర్తించడానికి, మీ ప్రాంత వాతావరణం చూపించడానికి మరియు పొలం వివరాలు నమోదు చేయడానికి మీరు కోరినప్పుడు మాత్రమే లొకేషన్ ఉపయోగించబడుతుంది.',
      note:
          'గ్రామ పేరు మరియు వాతావరణ సమాచారం కోసం ఇంటర్నెట్ అవసరం. మీరు GPS వదిలి గ్రామాన్ని చేతితో కూడా ఎంచుకోవచ్చు.',
      allowLabel: 'కొనసాగించు',
      skipLabel: 'ఇప్పుడు వద్దు',
    ),
    'hi': _DisclosureCopy(
      icon: Icons.location_on_outlined,
      title: 'लोकेशन अनुमति',
      body:
          'किसान मिथर केवल आपके द्वारा लोकेशन चुनने पर आपके गांव, मंडल और जिले की पहचान करने, स्थानीय मौसम दिखाने और खेत का स्थान दर्ज करने के लिए लोकेशन का उपयोग करता है।',
      note:
          'गांव और मौसम की जानकारी के लिए इंटरनेट आवश्यक है। आप GPS छोड़कर अपना गांव मैन्युअल रूप से भी चुन सकते हैं।',
      allowLabel: 'आगे बढ़ें',
      skipLabel: 'अभी नहीं',
    ),
    'kn': _DisclosureCopy(
      icon: Icons.location_on_outlined,
      title: 'ಸ್ಥಳದ ಅನುಮತಿ',
      body:
          'ನಿಮ್ಮ ಗ್ರಾಮ, ಮಂಡಲ ಮತ್ತು ಜಿಲ್ಲೆಯನ್ನು ಗುರುತಿಸಲು, ಸ್ಥಳೀಯ ಹವಾಮಾನ ತೋರಿಸಲು ಮತ್ತು ಜಮೀನಿನ ಸ್ಥಳವನ್ನು ದಾಖಲಿಸಲು ನೀವು ಕೇಳಿದಾಗ ಮಾತ್ರ ಕಿಸಾನ್ ಮಿತ್ರ ಸ್ಥಳದ ಮಾಹಿತಿಯನ್ನು ಬಳಸುತ್ತದೆ.',
      note:
          'ಗ್ರಾಮದ ಹೆಸರು ಮತ್ತು ಹವಾಮಾನ ಮಾಹಿತಿಗಾಗಿ ಇಂಟರ್ನೆಟ್ ಅಗತ್ಯವಿದೆ. ನೀವು GPS ಬಿಟ್ಟು ಕೈಯಾರೆ ಗ್ರಾಮವನ್ನು ಆಯ್ಕೆ ಮಾಡಬಹುದು.',
      allowLabel: 'ಮುಂದುವರಿಸಿ',
      skipLabel: 'ಈಗ ಬೇಡ',
    ),
  };

  static const Map<String, _DisclosureCopy> _micCopy = {
    'en': _DisclosureCopy(
      icon: Icons.mic_none_rounded,
      title: 'Microphone & Voice Access',
      body:
          'Your voice is recorded only when you tap the microphone button so Kissan Mithar can transcribe your speech and assist you in your language.',
      note:
          'Voice audio is processed over the internet by secure AI/speech services. You can always type instead of speaking.',
      allowLabel: 'Allow Microphone',
      skipLabel: 'Type Instead',
    ),
    'te': _DisclosureCopy(
      icon: Icons.mic_none_rounded,
      title: 'మైక్రోఫోన్ & వాయిస్ అనుమతి',
      body:
          'మీరు మైక్ బటన్ నొక్కినప్పుడు మాత్రమే మీ మాటను రికార్డ్ చేసి, మీ భాషలో సమాధానం ఇవ్వడానికి ఉపయోగించబడుతుంది.',
      note:
          'మీ వాయిస్ ఇంటర్నెట్ ద్వారా సురక్షిత AI/వాయిస్ సేవలతో ప్రాసెస్ అవుతుంది. మాట్లాడకుండా టైప్ కూడా చేయవచ్చు.',
      allowLabel: 'అనుమతించు',
      skipLabel: 'టైప్ చేస్తాను',
    ),
    'hi': _DisclosureCopy(
      icon: Icons.mic_none_rounded,
      title: 'माइक्रोफ़ोन और आवाज़ अनुमति',
      body:
          'जब आप माइक बटन दबाते हैं, केवल तभी आपकी आवाज़ रिकॉर्ड होकर आपकी भाषा में प्रश्न समझने और उत्तर देने के लिए उपयोग की जाती है।',
      note:
          'आवाज़ इंटरनेट के माध्यम से सुरक्षित AI/स्पीच सेवाओं द्वारा प्रोसेस होती है। आप बोलने के बजाय टाइप भी कर सकते हैं।',
      allowLabel: 'अनुमति दें',
      skipLabel: 'टाइप करें',
    ),
    'kn': _DisclosureCopy(
      icon: Icons.mic_none_rounded,
      title: 'ಮೈಕ್ರೊಫೋನ್ ಮತ್ತು ಧ್ವನಿ ಅನುಮತಿ',
      body:
          'ನೀವು ಮೈಕ್ ಬಟನ್ ಒತ್ತಿದಾಗ ಮಾತ್ರ ನಿಮ್ಮ ಧ್ವನಿಯನ್ನು ರೆಕಾರ್ಡ್ ಮಾಡಿ, ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ ಪ್ರಶ್ನೆಯನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ಬಳಸಲಾಗುತ್ತದೆ.',
      note:
          'ಧ್ವನಿಯನ್ನು ಇಂಟರ್ನೆಟ್ ಮೂಲಕ ಸುರಕ್ಷಿತ AI/ಧ್ವನಿ ಸೇವೆಗಳ ಮೂಲಕ ಸಂಸ್ಕರಿಸಲಾಗುತ್ತದೆ. ನೀವು ಬದಲು ಟೈಪ್ ಕೂಡ ಮಾಡಬಹುದು.',
      allowLabel: 'ಅನುಮತಿಸಿ',
      skipLabel: 'ಟೈಪ್ ಮಾಡಿ',
    ),
  };

  static const Map<String, _DisclosureCopy> _cameraCopy = {
    'en': _DisclosureCopy(
      icon: Icons.camera_alt_outlined,
      title: 'Camera & Farm Photos',
      body:
          'Kissan Mithar uses the camera only when you choose to take photos of crops, leaves, soil, land, produce, or your profile.',
      note:
          'Uploaded photos are stored securely and shared with our agronomists or KM 360 AI solely to answer your request. You can skip or use your photo gallery instead.',
      allowLabel: 'Open Camera',
      skipLabel: 'Cancel',
    ),
    'te': _DisclosureCopy(
      icon: Icons.camera_alt_outlined,
      title: 'కెమెరా & పంట ఫోటోలు',
      body:
          'మీరు పంట, ఆకులు, నేల, పొలం లేదా ప్రొఫైల్ ఫోటో తీయాలని ఎంచుకున్నప్పుడు మాత్రమే కెమెరా ఉపయోగించబడుతుంది.',
      note:
          'అప్‌లోడ్ చేసిన ఫోటోలు సురక్షితంగా నిల్వ చేయబడి, మీ అభ్యర్థన కోసం వ్యవసాయ నిపుణులు లేదా KM 360 AI తో మాత్రమే పంచబడతాయి.',
      allowLabel: 'కెమెరా తెరవండి',
      skipLabel: 'రద్దు చేయండి',
    ),
    'hi': _DisclosureCopy(
      icon: Icons.camera_alt_outlined,
      title: 'कैमरा और फसल की तस्वीरें',
      body:
          'कैमरा केवल तभी उपयोग किया जाता है जब आप फसल, पत्तियों, मिट्टी, खेत, उपज या प्रोफ़ाइल की फोटो लेना चुनते हैं।',
      note:
          'अपलोड की गई तस्वीरें सुरक्षित रूप से संग्रहीत की जाती हैं और केवल आपकी सहायता के लिए कृषि विशेषज्ञों या KM 360 AI के साथ साझा की जाती हैं।',
      allowLabel: 'कैमरा खोलें',
      skipLabel: 'रद्द करें',
    ),
    'kn': _DisclosureCopy(
      icon: Icons.camera_alt_outlined,
      title: 'ಕ್ಯಾಮೆರಾ ಮತ್ತು ಬೆಳೆ ಫೋಟೋಗಳು',
      body:
          'ಬೆಳೆ, ಎಲೆಗಳು, ಮಣ್ಣು, ಜಮೀನು ಅಥವಾ ಪ್ರೊಫೈಲ್ ಫೋಟೋ ತೆಗೆಯಲು ನೀವು ಆಯ್ಕೆ ಮಾಡಿದಾಗ ಮಾತ್ರ ಕ್ಯಾಮೆರಾ ಬಳಸಲಾಗುತ್ತದೆ.',
      note:
          'ಅಪ್‌ಲೋಡ್ ಮಾಡಿದ ಫೋಟೋಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಸಂಗ್ರಹಿಸಿ, ನಿಮ್ಮ ಸೇವಾ ವಿನಂತಿಗಾಗಿ ಕೃಷಿ ತಜ್ಞರು ಅಥವಾ KM 360 AI ಜೊತೆ ಮಾತ್ರ ಹಂಚಿಕೊಳ್ಳಲಾಗುತ್ತದೆ.',
      allowLabel: 'ಕ್ಯಾಮೆರಾ ತೆರೆಯಿರಿ',
      skipLabel: 'ರದ್ದುಮಾಡಿ',
    ),
  };
}

class _DisclosureCopy {
  final IconData icon;
  final String title;
  final String body;
  final String note;
  final String allowLabel;
  final String skipLabel;

  const _DisclosureCopy({
    required this.icon,
    required this.title,
    required this.body,
    required this.note,
    required this.allowLabel,
    required this.skipLabel,
  });
}
