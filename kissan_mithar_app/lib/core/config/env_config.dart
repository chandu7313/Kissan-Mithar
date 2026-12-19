import 'package:flutter/foundation.dart';

/// Build-time public client configuration.
///
/// Never bundle `.env` or private third-party API keys inside the mobile app.
/// Non-secret endpoint overrides may be passed via `--dart-define=...`.
class EnvConfig {
  EnvConfig._();

  static const String _defaultApiBaseUrl = 'https://api.kissanmithar.com/api';
  static const String _defaultCloudinaryCloudName = 'dazwmir34';
  static const String _defaultCloudinaryUploadPreset = 'kissan_mithar_uploads';

  static Future<void> initialize() async {
    if (kDebugMode) {
      debugPrint('[EnvConfig] Initialized for API: $apiBaseUrl');
    }
  }

  // Supabase is not used on the mobile client; kept disabled so no keys ship in the APK/AAB.
  static String get supabaseUrl => '';
  static String get supabaseAnonKey => '';
  static bool get isSupabaseConfigured => false;
  static Object? get supabaseClient => null;

  // Location / GPS
  static bool get useNativeGps =>
      const bool.fromEnvironment('USE_NATIVE_GPS', defaultValue: true);

  // Weather uses backend proxy GET /api/weather; client-side API keys are intentionally stripped.
  static String get weatherApiKey => '';
  static bool get isWeatherConfigured => false;

  // Cloudinary Image Storage (public unsigned upload preset only — NO secrets on client)
  static String get cloudinaryCloudName => const String.fromEnvironment(
        'CLOUDINARY_CLOUD_NAME',
        defaultValue: _defaultCloudinaryCloudName,
      );
  static String get cloudinaryUploadPreset => const String.fromEnvironment(
        'CLOUDINARY_UPLOAD_PRESET',
        defaultValue: _defaultCloudinaryUploadPreset,
      );
  static bool get isCloudinaryConfigured =>
      cloudinaryCloudName.isNotEmpty && !cloudinaryCloudName.contains('your-');

  // REST API Base URL
  static String get apiBaseUrl {
    const raw = String.fromEnvironment(
      'API_BASE_URL',
      defaultValue: _defaultApiBaseUrl,
    );
    return raw.isNotEmpty ? raw : _defaultApiBaseUrl;
  }
}
