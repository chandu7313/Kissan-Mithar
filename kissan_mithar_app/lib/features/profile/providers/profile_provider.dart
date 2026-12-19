import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/localization/app_language.dart';
import '../../../core/network/network_client.dart';
import '../../../core/services/cloudinary_service.dart';
import '../../auth/providers/auth_provider.dart' as app_auth;
import '../models/farmer_profile_model.dart';

class ProfileState {
  final FarmerProfile profile;
  final bool isLoading;
  final bool isUploadingPhoto;
  final String? errorMessage;
  final String? successMessage;

  const ProfileState({
    required this.profile,
    this.isLoading = false,
    this.isUploadingPhoto = false,
    this.errorMessage,
    this.successMessage,
  });

  // Convenience getters for backward compatibility
  String get name => profile.name;
  String get phone => profile.phoneNumber;
  String get village => profile.village;
  String get district => profile.district;
  String get stateName => profile.stateName;
  double get landAcres => profile.landAcres;
  String get primaryCrop => profile.primaryCrop;
  String? get photoUrl => profile.photoUrl;
  String get languageCode => profile.languageCode;

  ProfileState copyWith({
    FarmerProfile? profile,
    bool? isLoading,
    bool? isUploadingPhoto,
    String? errorMessage,
    String? successMessage,
  }) {
    return ProfileState(
      profile: profile ?? this.profile,
      isLoading: isLoading ?? this.isLoading,
      isUploadingPhoto: isUploadingPhoto ?? this.isUploadingPhoto,
      errorMessage: errorMessage,
      successMessage: successMessage,
    );
  }
}

class ProfileNotifier extends StateNotifier<ProfileState> {
  final NetworkClient _networkClient;
  static const String _prefProfileCacheKey = 'cached_farmer_profile';

  ProfileNotifier({NetworkClient? networkClient})
      : _networkClient = networkClient ?? NetworkClient(),
        super(ProfileState(profile: FarmerProfile.initialMock())) {
    _loadCachedProfileAndFetch();
  }

  Future<void> _loadCachedProfileAndFetch() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final cachedJson = prefs.getString(_prefProfileCacheKey);
      if (cachedJson != null && cachedJson.isNotEmpty) {
        final data = jsonDecode(cachedJson) as Map<String, dynamic>;
        state = state.copyWith(profile: FarmerProfile.fromJson(data));
      }
    } catch (_) {
      // Continue safely
    }

    await fetchProfile();
  }

  Future<void> fetchProfile() async {
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      final response = await _networkClient.get<dynamic>('/farmers/me');
      final raw = response.data;
      final data = raw is Map<String, dynamic> && raw['data'] is Map<String, dynamic>
          ? raw['data'] as Map<String, dynamic>
          : raw;

      if (data is Map<String, dynamic>) {
        final fetched = FarmerProfile.fromJson(data);
        state = state.copyWith(profile: fetched, isLoading: false);
        _cacheProfile(fetched);

        try {
          final appLang = AppLanguage.values.firstWhere(
            (l) => l.code == fetched.languageCode,
            orElse: () => AppLanguage.english,
          );
          LanguageProvider().setLanguage(appLang);
        } catch (_) {}
      } else {
        state = state.copyWith(isLoading: false);
      }
    } catch (e) {
      debugPrint('Fetch farmer profile fallback: $e');
      state = state.copyWith(isLoading: false);
    }
  }

  Future<bool> updateProfile({
    String? name,
    String? village,
    String? district,
    String? stateName,
    double? landAcres,
    String? primaryCrop,
  }) async {
    final updated = state.profile.copyWith(
      name: name,
      village: village,
      district: district,
      stateName: stateName,
      landAcres: landAcres,
      primaryCrop: primaryCrop,
    );

    state = state.copyWith(profile: updated, isLoading: true);
    _cacheProfile(updated);

    try {
      final payload = {
        // Village, district and state change only through "Change my village" (checked lists, history).
        'name': updated.name,
        'landAcres': updated.landAcres,
        'primaryCrop': updated.primaryCrop,
      };

      await _networkClient.patch<dynamic>(
        '/farmers/me',
        data: payload,
      );

      state = state.copyWith(
        isLoading: false,
        successMessage: 'Profile updated successfully',
      );
      return true;
    } catch (e) {
      debugPrint('Update profile backend fallback: $e');
      state = state.copyWith(
        isLoading: false,
        successMessage: 'Profile updated locally',
      );
      return true;
    }
  }

  Future<bool> updateProfilePhoto(String localFilePath) async {
    state = state.copyWith(isUploadingPhoto: true, errorMessage: null);

    try {
      // 1. Upload to Cloudinary
      final uploadedUrl = await CloudinaryService.uploadImage(localFilePath);

      // 2. Update local state
      final updated = state.profile.copyWith(photoUrl: uploadedUrl);
      state = state.copyWith(profile: updated, isUploadingPhoto: false);
      _cacheProfile(updated);

      // 3. Sync with backend
      await _networkClient.patch<dynamic>(
        '/farmers/me',
        data: {'photoUrl': uploadedUrl},
      );

      return true;
    } catch (e) {
      debugPrint('Profile photo upload error: $e');
      state = state.copyWith(
        isUploadingPhoto: false,
        errorMessage: 'Failed to upload photo. Please try again.',
      );
      return false;
    }
  }

  /// Removes the farmer's profile photo locally and syncs null photoUrl to backend.
  Future<bool> removeProfilePhoto() async {
    final updated = state.profile.copyWith(clearPhoto: true);
    state = state.copyWith(
      profile: updated,
      errorMessage: null,
      successMessage: 'Profile photo removed',
    );
    _cacheProfile(updated);

    try {
      await _networkClient.patch<dynamic>(
        '/farmers/me',
        data: {'photoUrl': null},
      );
      return true;
    } catch (e) {
      debugPrint('Profile photo remove backend fallback: $e');
      return true;
    }
  }

  /// Clears in-memory image caches and non-essential local app cache keys.
  Future<void> clearLocalCache() async {
    try {
      PaintingBinding.instance.imageCache.clear();
      PaintingBinding.instance.imageCache.clearLiveImages();
    } catch (e) {
      debugPrint('Image cache clear warning: $e');
    }

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove('cached_weather_data');
      await prefs.remove('orchard_planning_draft_v1');
    } catch (e) {
      debugPrint('Local cache clear warning: $e');
    }
  }

  Future<void> setLanguage(AppLanguage language) async {
    // 1. Update app-wide language immediately
    LanguageProvider().setLanguage(language);

    // 2. Update profile state
    final updated = state.profile.copyWith(languageCode: language.code);
    state = state.copyWith(profile: updated);
    _cacheProfile(updated);

    // 3. Sync preference with backend
    try {
      await _networkClient.patch<dynamic>(
        '/farmers/me',
        data: {'languageCode': language.code},
      );
    } catch (e) {
      debugPrint('Language preference sync fallback: $e');
    }
  }

  Future<void> logout() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.clear();
    } catch (_) {}

    state = ProfileState(profile: FarmerProfile.initialMock());
  }

  /// Sends an OTP to the authenticated farmer's registered mobile number
  /// to verify permanent account deletion.
  Future<void> sendAccountDeletionOtp() async {
    final phone = state.profile.phoneNumber;
    await _networkClient.post(
      '/auth/account-deletion/send-otp',
      data: {'phoneNumber': phone},
    );
  }

  /// Permanently deletes the signed-in farmer account via OTP confirmation,
  /// clearing local cached profile data on success.
  Future<Map<String, dynamic>> deleteMyAccount({
    required String otp,
    String? reason,
  }) async {
    final response = await _networkClient.delete(
      '/farmers/me',
      data: {
        'otp': otp.trim(),
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    await logout();
    final data = response.data is Map ? (response.data['data'] as Map?) : null;
    return data?.cast<String, dynamic>() ?? {'deleted': true};
  }

  Future<void> _cacheProfile(FarmerProfile profile) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_prefProfileCacheKey, jsonEncode(profile.toJson()));
    } catch (_) {}
  }
}

final profileProvider =
    StateNotifierProvider<ProfileNotifier, ProfileState>((ref) {
  final notifier = ProfileNotifier();
  ref.listen<app_auth.AuthState>(app_auth.authProvider, (prev, next) {
    if (next.isAuthenticated &&
        next.token != null &&
        next.token != prev?.token) {
      notifier.fetchProfile();
    }
  });
  return notifier;
});
