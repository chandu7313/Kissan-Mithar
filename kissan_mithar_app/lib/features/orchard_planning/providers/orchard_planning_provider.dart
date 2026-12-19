import 'dart:convert';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/error/failures.dart';
import '../../../core/network/network_client.dart';
import '../../../core/services/cloudinary_service.dart';

class OrchardDraftState {
  final int currentStep; // 0: Photos, 1: Location, 2: Land Details

  // Step 0: Survey Map
  final String? surveyMapPath;
  final String? surveyMapType; // 'PDF', 'Camera', 'Gallery'

  // Step 1: Photos
  final String? frontPhoto;
  final String? leftPhoto;
  final String? rightPhoto;
  final String? centerPhoto;
  final List<String> galleryPhotos;

  // Step 2: Location
  final double latitude;
  final double longitude;
  final String village;
  final String district;
  final String stateName;
  final bool isLocating;

  // Step 3: Land Details
  final String landSize; // '<1 Acre', '1-3 Acres', '3-5 Acres', 'Above 5 Acres'; empty until the farmer chooses
  final List<String> waterSources; // 'Borewell', 'Canal', 'Drip', 'Rain'
  final List<String> soilTypes; // 'Red Soil', 'Black Soil', 'Sandy Soil'
  final List<String> existingCrops; // 'Cotton', 'Soybean', 'Paddy', 'Sugarcane', 'Vegetables', 'None / Fallow'
  // Unanswered (null / empty) until the farmer says otherwise. Nothing is assumed on their behalf.
  final bool? hasElectricity;
  final bool? hasDripIrrigation;
  final double? budget; // ₹20,000 to ₹1,00,000+
  final List<String> preferredOrchards; // 'Mango (Kesar Variety)', 'Guava (Taiwan Pink)', etc.
  final bool needExpertSuggestion;
  final String expectedGoal; // 'Higher Profit', 'Less Water', 'Export Quality', 'Organic Farming', 'Long-Term Income'
  final String? voiceNotePath;
  final int voiceDurationSeconds;
  final bool isRecordingVoice;
  final bool isPlayingVoice;

  // Submission & Tracker
  final bool isSubmitting;
  final bool submissionSuccess;
  final String requestId;
  final int currentStage; // 0: Submitted, 1: Under Review, 2: Expert Assigned, 3: Plan Ready, 4: Completed
  final String submittedDate;
  final String? errorMessage;
  /// One-off message for the farmer (e.g. "location could not be detected"); never saved with the draft.
  final String? notice;
  final Map<String, dynamic>? planReport;

  const OrchardDraftState({
    this.currentStep = 0,
    this.surveyMapPath,
    this.surveyMapType,
    this.frontPhoto,
    this.leftPhoto,
    this.rightPhoto,
    this.centerPhoto,
    this.galleryPhotos = const [],
    // Location starts unset (0, 0): it is only ever the farmer's real GPS fix, a map pin, or what they type.
    this.latitude = 0.0,
    this.longitude = 0.0,
    this.village = '',
    this.district = '',
    this.stateName = '',
    this.isLocating = false,
    this.landSize = '',
    this.waterSources = const [],
    this.soilTypes = const [],
    this.existingCrops = const [],
    this.hasElectricity,
    this.hasDripIrrigation,
    this.budget,
    this.preferredOrchards = const [],
    this.needExpertSuggestion = false,
    this.expectedGoal = '',
    this.voiceNotePath,
    this.voiceDurationSeconds = 0,
    this.isRecordingVoice = false,
    this.isPlayingVoice = false,
    this.isSubmitting = false,
    this.submissionSuccess = false,
    this.requestId = '',
    this.currentStage = 0, // 0: Submitted
    this.submittedDate = '',
    this.errorMessage,
    this.notice,
    this.planReport,
  });

  String get formattedAddress => 'Village: $village\nDistrict: $district\nState: $stateName';

  int get capturedPhotosCount {
    int count = 0;
    if (frontPhoto != null) count++;
    if (leftPhoto != null) count++;
    if (rightPhoto != null) count++;
    if (centerPhoto != null) count++;
    count += galleryPhotos.length;
    return count;
  }

  bool get isStep1Valid => capturedPhotosCount > 0;
  /// True once the farmer has a real location: a GPS fix or a pin on the map.
  bool get hasLocation => latitude != 0.0 || longitude != 0.0;

  bool get isStep2Valid => hasLocation;
  bool get isStep3Valid => landSize.isNotEmpty && soilTypes.isNotEmpty;

  OrchardDraftState copyWith({
    int? currentStep,
    String? surveyMapPath,
    String? surveyMapType,
    String? frontPhoto,
    String? leftPhoto,
    String? rightPhoto,
    String? centerPhoto,
    List<String>? galleryPhotos,
    double? latitude,
    double? longitude,
    String? village,
    String? district,
    String? stateName,
    bool? isLocating,
    String? landSize,
    List<String>? waterSources,
    List<String>? soilTypes,
    List<String>? existingCrops,
    bool? hasElectricity,
    bool? hasDripIrrigation,
    double? budget,
    List<String>? preferredOrchards,
    bool? needExpertSuggestion,
    String? expectedGoal,
    String? voiceNotePath,
    int? voiceDurationSeconds,
    bool? isRecordingVoice,
    bool? isPlayingVoice,
    bool? isSubmitting,
    bool? submissionSuccess,
    String? requestId,
    int? currentStage,
    String? submittedDate,
    String? errorMessage,
    String? notice,
    Map<String, dynamic>? planReport,
    bool clearVoiceNote = false,
    bool clearMessages = false,
  }) {
    return OrchardDraftState(
      currentStep: currentStep ?? this.currentStep,
      surveyMapPath: surveyMapPath ?? this.surveyMapPath,
      surveyMapType: surveyMapType ?? this.surveyMapType,
      frontPhoto: frontPhoto ?? this.frontPhoto,
      leftPhoto: leftPhoto ?? this.leftPhoto,
      rightPhoto: rightPhoto ?? this.rightPhoto,
      centerPhoto: centerPhoto ?? this.centerPhoto,
      galleryPhotos: galleryPhotos ?? this.galleryPhotos,
      latitude: latitude ?? this.latitude,
      longitude: longitude ?? this.longitude,
      village: village ?? this.village,
      district: district ?? this.district,
      stateName: stateName ?? this.stateName,
      isLocating: isLocating ?? this.isLocating,
      landSize: landSize ?? this.landSize,
      waterSources: waterSources ?? this.waterSources,
      soilTypes: soilTypes ?? this.soilTypes,
      existingCrops: existingCrops ?? this.existingCrops,
      hasElectricity: hasElectricity ?? this.hasElectricity,
      hasDripIrrigation: hasDripIrrigation ?? this.hasDripIrrigation,
      budget: budget ?? this.budget,
      preferredOrchards: preferredOrchards ?? this.preferredOrchards,
      needExpertSuggestion: needExpertSuggestion ?? this.needExpertSuggestion,
      expectedGoal: expectedGoal ?? this.expectedGoal,
      voiceNotePath: clearVoiceNote ? null : (voiceNotePath ?? this.voiceNotePath),
      voiceDurationSeconds: clearVoiceNote ? 0 : (voiceDurationSeconds ?? this.voiceDurationSeconds),
      isRecordingVoice: isRecordingVoice ?? this.isRecordingVoice,
      isPlayingVoice: isPlayingVoice ?? this.isPlayingVoice,
      isSubmitting: isSubmitting ?? this.isSubmitting,
      submissionSuccess: submissionSuccess ?? this.submissionSuccess,
      requestId: requestId ?? this.requestId,
      currentStage: currentStage ?? this.currentStage,
      submittedDate: submittedDate ?? this.submittedDate,
      errorMessage: clearMessages ? null : (errorMessage ?? this.errorMessage),
      notice: clearMessages ? null : (notice ?? this.notice),
      planReport: planReport ?? this.planReport,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'currentStep': currentStep,
      'frontPhoto': frontPhoto,
      'leftPhoto': leftPhoto,
      'rightPhoto': rightPhoto,
      'centerPhoto': centerPhoto,
      'galleryPhotos': galleryPhotos,
      'latitude': latitude,
      'longitude': longitude,
      'village': village,
      'district': district,
      'stateName': stateName,
      'landSize': landSize,
      'waterSources': waterSources,
      'soilTypes': soilTypes,
      'existingCrops': existingCrops,
      'hasElectricity': hasElectricity,
      'hasDripIrrigation': hasDripIrrigation,
      'budget': budget,
      'preferredOrchards': preferredOrchards,
      'needExpertSuggestion': needExpertSuggestion,
      'expectedGoal': expectedGoal,
      'voiceNotePath': voiceNotePath,
      'voiceDurationSeconds': voiceDurationSeconds,
      'requestId': requestId,
      'currentStage': currentStage,
      'submittedDate': submittedDate,
    };
  }

  factory OrchardDraftState.fromJson(Map<String, dynamic> json) {
    return OrchardDraftState(
      currentStep: json['currentStep'] ?? 0,
      frontPhoto: json['frontPhoto'],
      leftPhoto: json['leftPhoto'],
      rightPhoto: json['rightPhoto'],
      centerPhoto: json['centerPhoto'],
      galleryPhotos: List<String>.from(json['galleryPhotos'] ?? []),
      latitude: (json['latitude'] as num?)?.toDouble() ?? 0.0,
      longitude: (json['longitude'] as num?)?.toDouble() ?? 0.0,
      village: json['village'] ?? '',
      district: json['district'] ?? '',
      stateName: json['stateName'] ?? '',
      landSize: json['landSize'] ?? '',
      waterSources: json['waterSources'] != null ? List<String>.from(json['waterSources']) : [],
      soilTypes: json['soilTypes'] != null ? List<String>.from(json['soilTypes']) : [],
      existingCrops: List<String>.from(json['existingCrops'] ?? const []),
      hasElectricity: json['hasElectricity'] as bool?,
      hasDripIrrigation: json['hasDripIrrigation'] as bool?,
      budget: (json['budget'] as num?)?.toDouble(),
      preferredOrchards: List<String>.from(json['preferredOrchards'] ?? const []),
      needExpertSuggestion: json['needExpertSuggestion'] ?? false,
      expectedGoal: json['expectedGoal'] ?? '',
      voiceNotePath: json['voiceNotePath'],
      voiceDurationSeconds: json['voiceDurationSeconds'] ?? 0,
      requestId: json['requestId'] ?? '',
      currentStage: json['currentStage'] ?? 0,
      submittedDate: json['submittedDate'] ?? '',
    );
  }
}

class OrchardPlanningNotifier extends StateNotifier<OrchardDraftState> {
  final NetworkClient _networkClient;
  final Future<String> Function(String path) _uploadImage;
  final Future<String> Function(String path) _uploadAudio;
  // v3: drafts saved by older versions contain made-up defaults (location, budget, electricity...) that
  // would otherwise be restored as if the farmer had answered them.
  static const String _storageKey = 'kissan_mithar_orchard_draft_v3';
  static const String _legacyStorageKey = 'kissan_mithar_orchard_draft_v2';
  static const String _submissionKeyStorageKey = 'kissan_mithar_orchard_submission_key_v1';

  /// Local file path -> uploaded https URL, so a retry after a failed submit never uploads a file twice.
  final Map<String, String> _uploaded = {};

  OrchardPlanningNotifier({
    NetworkClient? networkClient,
    Future<String> Function(String path)? uploadImage,
    Future<String> Function(String path)? uploadAudio,
  })  : _networkClient = networkClient ?? NetworkClient(),
        _uploadImage = uploadImage ?? CloudinaryService.uploadImage,
        _uploadAudio = uploadAudio ?? CloudinaryService.uploadAudio,
        super(const OrchardDraftState()) {
    loadDraftFromStorage();
  }

  // --- Step Navigation ---
  void setStep(int step) {
    if (step >= 0 && step <= 4) {
      state = state.copyWith(currentStep: step);
      saveDraftToStorage();
    }
  }

  void nextStep() {
    if (state.currentStep < 4) {
      state = state.copyWith(currentStep: state.currentStep + 1);
      saveDraftToStorage();
    }
  }

  void prevStep() {
    if (state.currentStep > 0) {
      state = state.copyWith(currentStep: state.currentStep - 1);
      saveDraftToStorage();
    }
  }

  // --- Step 0: Survey Map ---
  void setSurveyMap(String path, String type) {
    state = state.copyWith(surveyMapPath: path, surveyMapType: type);
    saveDraftToStorage();
  }

  void clearSurveyMap() {
    state = OrchardDraftState(
      currentStep: state.currentStep,
      frontPhoto: state.frontPhoto,
      leftPhoto: state.leftPhoto,
      rightPhoto: state.rightPhoto,
      centerPhoto: state.centerPhoto,
      galleryPhotos: state.galleryPhotos,
      latitude: state.latitude,
      longitude: state.longitude,
      village: state.village,
      district: state.district,
      stateName: state.stateName,
      isLocating: state.isLocating,
      landSize: state.landSize,
      waterSources: state.waterSources,
      soilTypes: state.soilTypes,
      existingCrops: state.existingCrops,
      hasElectricity: state.hasElectricity,
      hasDripIrrigation: state.hasDripIrrigation,
      budget: state.budget,
      preferredOrchards: state.preferredOrchards,
      needExpertSuggestion: state.needExpertSuggestion,
      expectedGoal: state.expectedGoal,
      voiceNotePath: state.voiceNotePath,
      voiceDurationSeconds: state.voiceDurationSeconds,
      isRecordingVoice: state.isRecordingVoice,
      isPlayingVoice: state.isPlayingVoice,
    );
    saveDraftToStorage();
  }

  // --- Step 1: Photos ---
  void setPhoto(String angle, String path) {
    switch (angle.toLowerCase()) {
      case 'front':
        state = state.copyWith(frontPhoto: path);
        break;
      case 'left':
        state = state.copyWith(leftPhoto: path);
        break;
      case 'right':
        state = state.copyWith(rightPhoto: path);
        break;
      case 'center':
        state = state.copyWith(centerPhoto: path);
        break;
    }
    saveDraftToStorage();
  }

  void clearPhoto(String angle) {
    switch (angle.toLowerCase()) {
      case 'front':
        state = state.copyWith(frontPhoto: '');
        break;
      case 'left':
        state = state.copyWith(leftPhoto: '');
        break;
      case 'right':
        state = state.copyWith(rightPhoto: '');
        break;
      case 'center':
        state = state.copyWith(centerPhoto: '');
        break;
    }
    saveDraftToStorage();
  }

  void addGalleryPhoto(String path) {
    final updated = List<String>.from(state.galleryPhotos)..add(path);
    state = state.copyWith(galleryPhotos: updated);
    saveDraftToStorage();
  }

  // --- Step 2: Location ---
  /// Uses the device's real GPS fix. If it cannot get one, the location stays as it was (unset until the
  /// farmer picks it on the map); nothing is ever guessed. Village / district / state are left for the
  /// farmer to fill in, because no address lookup is available here.
  Future<void> autoDetectLocation({bool requestIfDenied = false}) async {
    state = state.copyWith(isLocating: true);
    const couldNotDetect =
        'Could not detect your location. Please turn on location access, or choose your land on the map.';
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        state = state.copyWith(isLocating: false, notice: couldNotDetect);
        return;
      }

      LocationPermission permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        if (!requestIfDenied) {
          state = state.copyWith(isLocating: false);
          return;
        }
        permission = await Geolocator.requestPermission();
      }
      if (permission != LocationPermission.whileInUse && permission != LocationPermission.always) {
        state = state.copyWith(isLocating: false, notice: couldNotDetect);
        return;
      }

      final position = await Geolocator.getCurrentPosition(
        desiredAccuracy: LocationAccuracy.high,
        timeLimit: const Duration(seconds: 10),
      );

      state = state.copyWith(
        latitude: position.latitude,
        longitude: position.longitude,
        isLocating: false,
      );
      saveDraftToStorage();
    } catch (e) {
      state = state.copyWith(isLocating: false, notice: couldNotDetect);
    }
  }

  void setLocationDetails({
    required double lat,
    required double lng,
    String? village,
    String? district,
    String? stateName,
  }) {
    state = state.copyWith(
      latitude: lat,
      longitude: lng,
      village: village ?? state.village,
      district: district ?? state.district,
      stateName: stateName ?? state.stateName,
    );
    saveDraftToStorage();
  }

  // --- Step 3: Land Details ---
  void setLandSize(String size) {
    state = state.copyWith(landSize: size);
    saveDraftToStorage();
  }

  void toggleWaterSource(String source) {
    final current = List<String>.from(state.waterSources);
    if (current.contains(source)) {
      if (current.length > 1) {
        current.remove(source);
      }
    } else {
      current.add(source);
    }
    state = state.copyWith(waterSources: current);
    saveDraftToStorage();
  }

  void toggleSoilType(String soil) {
    final updated = List<String>.from(state.soilTypes);
    if (updated.contains(soil)) {
      updated.remove(soil);
    } else {
      updated.add(soil);
    }
    state = state.copyWith(soilTypes: updated);
    saveDraftToStorage();
  }

  void toggleExistingCrop(String crop) {
    final current = List<String>.from(state.existingCrops);
    if (crop == 'None / Fallow') {
      state = state.copyWith(existingCrops: ['None / Fallow']);
    } else {
      current.remove('None / Fallow');
      if (current.contains(crop)) {
        current.remove(crop);
      } else {
        current.add(crop);
      }
      state = state.copyWith(existingCrops: current.isEmpty ? ['None / Fallow'] : current);
    }
    saveDraftToStorage();
  }

  void setElectricity(bool value) {
    state = state.copyWith(hasElectricity: value);
    saveDraftToStorage();
  }

  void setDripIrrigation(bool value) {
    state = state.copyWith(hasDripIrrigation: value);
    saveDraftToStorage();
  }

  void setBudget(double budget) {
    state = state.copyWith(budget: budget);
    saveDraftToStorage();
  }

  void togglePreferredOrchard(String orchard) {
    final current = List<String>.from(state.preferredOrchards);
    if (current.contains(orchard)) {
      current.remove(orchard);
    } else {
      current.add(orchard);
    }
    state = state.copyWith(
      preferredOrchards: current,
      needExpertSuggestion: false,
    );
    saveDraftToStorage();
  }

  void toggleExpertSuggestion() {
    final currentSuggestion = !state.needExpertSuggestion;
    state = state.copyWith(
      needExpertSuggestion: currentSuggestion,
      preferredOrchards: currentSuggestion ? [] : ['Mango (Kesar Variety)'],
    );
    saveDraftToStorage();
  }

  void setExpectedGoal(String goal) {
    state = state.copyWith(expectedGoal: goal);
    saveDraftToStorage();
  }

  void setVoiceNote(String path, int durationSeconds) {
    state = state.copyWith(
      voiceNotePath: path,
      voiceDurationSeconds: durationSeconds,
      isRecordingVoice: false,
    );
    saveDraftToStorage();
  }

  void setRecordingVoice(bool recording) {
    state = state.copyWith(isRecordingVoice: recording);
  }

  void setPlayingVoice(bool playing) {
    state = state.copyWith(isPlayingVoice: playing);
  }

  void clearVoiceNote() {
    state = state.copyWith(clearVoiceNote: true);
    saveDraftToStorage();
  }

  // --- Submission Pipeline ---

  /// One key per submission attempt, kept on the device until the attempt succeeds. The server treats the
  /// same key as the same submission, so a retry (this app also retries automatically on timeouts), a
  /// lost response or a double tap can never create a second request.
  Future<String> _submissionKey() async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getString(_submissionKeyStorageKey);
    if (existing != null && existing.isNotEmpty) return existing;
    final random = Random.secure();
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    final key = 'km-${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}-'
        '${List.generate(16, (_) => chars[random.nextInt(chars.length)]).join()}';
    await prefs.setString(_submissionKeyStorageKey, key);
    return key;
  }

  /// Uploads a local file and returns its https URL. Anything that is not a real URL (the upload helpers
  /// hand back the local path when an upload fails) is an error: a device path must never be submitted.
  Future<String> _uploadOnce(String path, {bool audio = false}) async {
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    final cached = _uploaded[path];
    if (cached != null) return cached;
    final url = audio ? await _uploadAudio(path) : await _uploadImage(path);
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      throw const ServerFailure('upload failed');
    }
    return _uploaded[path] = url;
  }

  Future<bool> submitOrchardPlan() async {
    if (state.isSubmitting) return false; // a second tap while one is already running

    if (!state.hasLocation) {
      state = state.copyWith(errorMessage: 'Please set the location of your land before submitting.');
      return false;
    }

    if (state.landSize.isEmpty) {
      state = state.copyWith(errorMessage: 'Please choose your land size before submitting.');
      return false;
    }

    state = state.copyWith(isSubmitting: true, clearMessages: true);

    try {
      final key = await _submissionKey();

      // 1. Upload every photo and the survey map. If any fail, nothing is submitted and the draft is kept.
      final named = <String, String>{
        if ((state.frontPhoto ?? '').isNotEmpty) 'front': state.frontPhoto!,
        if ((state.leftPhoto ?? '').isNotEmpty) 'left': state.leftPhoto!,
        if ((state.rightPhoto ?? '').isNotEmpty) 'right': state.rightPhoto!,
        if ((state.centerPhoto ?? '').isNotEmpty) 'center': state.centerPhoto!,
        if ((state.surveyMapPath ?? '').isNotEmpty) 'surveyMap': state.surveyMapPath!,
      };
      final List<String> uploadedNamed;
      final List<String> uploadedGallery;
      try {
        uploadedNamed = await Future.wait(named.values.map(_uploadOnce));
        uploadedGallery = await Future.wait(state.galleryPhotos.where((p) => p.isNotEmpty).map(_uploadOnce));
      } catch (_) {
        state = state.copyWith(
          isSubmitting: false,
          errorMessage: 'Photo upload failed, so nothing was submitted. Please check your internet connection and try again.',
        );
        return false;
      }
      final urls = Map<String, String>.fromIterables(named.keys, uploadedNamed);

      // 2. The voice note is optional: if it cannot be uploaded, submit without it and say so.
      String? voiceUrl;
      String? notice;
      if ((state.voiceNotePath ?? '').isNotEmpty) {
        try {
          voiceUrl = await _uploadOnce(state.voiceNotePath!, audio: true);
        } catch (_) {
          notice = 'Your plan was submitted, but the voice note could not be uploaded and was not sent.';
        }
      }

      final payload = {
        'clientRequestId': key,
        'photos': {
          for (final angle in const ['front', 'left', 'right', 'center'])
            if (urls[angle] != null) angle: urls[angle],
          if (uploadedGallery.isNotEmpty) 'gallery': uploadedGallery,
        },
        if (urls['surveyMap'] != null) 'surveyMapUrl': urls['surveyMap'],
        if (state.surveyMapType != null && urls['surveyMap'] != null) 'surveyMapType': state.surveyMapType,
        'gps': {
          'latitude': state.latitude,
          'longitude': state.longitude,
          if (state.village.isNotEmpty) 'village': state.village,
          if (state.district.isNotEmpty) 'district': state.district,
          if (state.stateName.isNotEmpty) 'state': state.stateName,
        },
        'landDetails': {
          'size': state.landSize,
          'soilType': state.soilTypes.join(', '),
          'waterSources': state.waterSources,
          'existingCrops': state.existingCrops,
          if (state.hasElectricity != null) 'electricity': state.hasElectricity,
          if (state.hasDripIrrigation != null) 'drip': state.hasDripIrrigation,
        },
        'preferences': {
          if (state.budget != null) 'budget': state.budget,
          if (state.expectedGoal.isNotEmpty) 'expectedGoal': state.expectedGoal,
          'preferredOrchards': state.preferredOrchards,
          'needExpertSuggestion': state.needExpertSuggestion,
        },
        'voiceNoteUrl': ?voiceUrl,
      };

      final res = await _networkClient.post<dynamic>('/orchard-requests', data: payload);
      final body = res.data;
      final data = body is Map<String, dynamic> && body['success'] == true ? body['data'] : null;
      final id = data is Map<String, dynamic> ? data['id']?.toString() : null;
      if (id == null || id.isEmpty) {
        // Not a confirmed submission: keep the draft and the key so a retry cannot duplicate it.
        throw const ServerFailure('Submission was not confirmed');
      }

      // 3. Confirmed. Forget the draft and the key so the next survey starts clean.
      final submittedAt = DateTime.tryParse('${(data as Map<String, dynamic>)['submittedAt']}')?.toLocal() ?? DateTime.now();
      await _clearStoredDraft();
      state = state.copyWith(
        isSubmitting: false,
        submissionSuccess: true,
        requestId: id,
        currentStage: 0, // Submitted
        submittedDate: '${submittedAt.day} ${_monthName(submittedAt.month)} ${submittedAt.year}',
        notice: notice,
      );
      return true;
    } catch (e) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: e is ValidationFailure
            ? e.message
            : 'Unable to submit your plan. Your answers are saved; please try again.',
      );
      return false;
    }
  }

  void clearNotice() {
    if (state.notice != null) state = state.copyWith(clearMessages: true);
  }

  Future<void> _clearStoredDraft() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_storageKey);
      await prefs.remove(_submissionKeyStorageKey);
    } catch (e) {
      debugPrint('Failed to clear orchard draft: $e');
    }
  }

  static String _monthName(int month) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[(month - 1).clamp(0, 11)];
  }

  // --- Persistence ---
  Future<void> saveDraftToStorage() async {
    if (state.submissionSuccess) return; // a submitted survey is not a draft any more
    try {
      final prefs = await SharedPreferences.getInstance();
      final jsonString = jsonEncode(state.toJson());
      await prefs.setString(_storageKey, jsonString);
    } catch (e) {
      debugPrint('Failed to save orchard draft: $e');
    }
  }

  Future<void> loadDraftFromStorage() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_legacyStorageKey);
      final jsonString = prefs.getString(_storageKey);
      if (jsonString != null && jsonString.isNotEmpty) {
        final Map<String, dynamic> jsonMap = jsonDecode(jsonString);
        state = OrchardDraftState.fromJson(jsonMap);
      }
    } catch (e) {
      debugPrint('Failed to load orchard draft: $e');
    }
  }
}

final orchardPlanningProvider =
    StateNotifierProvider.autoDispose<OrchardPlanningNotifier, OrchardDraftState>((ref) {
  return OrchardPlanningNotifier();
});
