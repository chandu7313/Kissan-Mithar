import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import '../../../core/network/network_client.dart';

/// A place in Kissan Mithar's official lists (or, outside them, just its name).
@immutable
class Place {
  const Place(this.name, {this.id});
  final String? id;
  final String name;

  static Place? fromJson(Object? json) {
    if (json is! Map) return null;
    final name = json['name'];
    if (name is! String || name.trim().isEmpty) return null;
    final id = json['id'];
    return Place(name, id: id is String && id.isNotEmpty ? id : null);
  }
}

/// How far the server could place the farmer from the phone's GPS.
enum LocateStatus { village, mandal, district, outside, unknown }

@immutable
class LocateResult {
  const LocateResult({
    required this.status,
    this.state,
    this.district,
    this.mandal,
    this.village,
    this.pinCode,
    this.inCoverage = false,
    this.lowAccuracy = false,
    this.nearby = const [],
  });

  final LocateStatus status;
  final String? state;
  final Place? district;
  final Place? mandal;
  final Place? village;
  final String? pinCode;
  final bool inCoverage;
  final bool lowAccuracy;

  /// Villages of the found mandal, nearest first: a quick list when the village was not found.
  final List<Place> nearby;

  factory LocateResult.fromJson(Object? json) {
    if (json is! Map) return const LocateResult(status: LocateStatus.unknown);
    const statuses = {
      'VILLAGE': LocateStatus.village,
      'MANDAL': LocateStatus.mandal,
      'DISTRICT': LocateStatus.district,
      'OUTSIDE': LocateStatus.outside,
    };
    final nearby = json['nearby'];
    final state = json['state'];
    final pin = json['pinCode'];
    return LocateResult(
      status: statuses[json['status']] ?? LocateStatus.unknown,
      state: state is String ? state : null,
      district: Place.fromJson(json['district']),
      mandal: Place.fromJson(json['mandal']),
      village: Place.fromJson(json['village']),
      pinCode: pin is String ? pin : null,
      inCoverage: json['inCoverage'] == true,
      lowAccuracy: json['lowAccuracy'] == true,
      nearby: nearby is List ? nearby.map(Place.fromJson).whereType<Place>().toList() : const [],
    );
  }
}

/// A GPS reading.
@immutable
class GpsFix {
  const GpsFix({required this.latitude, required this.longitude, required this.accuracyM, required this.capturedAt});
  final double latitude;
  final double longitude;
  final double accuracyM;
  final DateTime capturedAt;
}

enum GpsProblem { off, denied, blocked, timeout }

class GpsException implements Exception {
  const GpsException(this.problem);
  final GpsProblem problem;
}

/// The phone's location (foreground only, asked when the farmer taps the button).
class DeviceLocation {
  const DeviceLocation();

  Future<GpsFix> current() async {
    if (!await Geolocator.isLocationServiceEnabled()) throw const GpsException(GpsProblem.off);
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
    if (permission == LocationPermission.deniedForever) throw const GpsException(GpsProblem.blocked);
    if (permission != LocationPermission.whileInUse && permission != LocationPermission.always) {
      throw const GpsException(GpsProblem.denied);
    }
    try {
      final p = await Geolocator.getCurrentPosition(
        desiredAccuracy: LocationAccuracy.high,
        timeLimit: const Duration(seconds: 20),
      );
      return GpsFix(latitude: p.latitude, longitude: p.longitude, accuracyM: p.accuracy, capturedAt: p.timestamp);
    } on Exception {
      // No fresh fix in time (indoors): the last known one is better than nothing.
      final last = await Geolocator.getLastKnownPosition();
      if (last == null) throw const GpsException(GpsProblem.timeout);
      return GpsFix(latitude: last.latitude, longitude: last.longitude, accuracyM: last.accuracy, capturedAt: last.timestamp);
    }
  }

  Future<void> openSettings({bool app = false}) async {
    try {
      app ? await Geolocator.openAppSettings() : await Geolocator.openLocationSettings();
    } catch (_) {}
  }
}

/// What the farmer confirmed, ready to save.
@immutable
class LocationChoice {
  const LocationChoice({
    required this.source,
    this.fix,
    this.districtId,
    this.mandalId,
    this.villageId,
    this.stateName,
    this.districtName,
    this.mandalName,
    this.villageName,
    this.pinCode,
  });

  /// GPS (detected and confirmed) or MANUAL (chosen from the lists).
  final String source;
  final GpsFix? fix;
  final String? districtId;
  final String? mandalId;
  final String? villageId;
  final String? stateName;
  final String? districtName;
  final String? mandalName;
  final String? villageName;
  final String? pinCode;

  Map<String, dynamic> toJson() => {
        'source': source,
        if (fix != null) ...{
          'latitude': fix!.latitude,
          'longitude': fix!.longitude,
          'accuracyM': fix!.accuracyM,
          'capturedAt': fix!.capturedAt.toUtc().toIso8601String(),
        },
        'districtId': ?districtId,
        'mandalId': ?mandalId,
        'villageId': ?villageId,
        'stateName': ?stateName,
        'districtName': ?districtName,
        'mandalName': ?mandalName,
        'villageName': ?villageName,
        'pinCode': ?pinCode,
      };
}

class LocationApi {
  LocationApi({NetworkClient? client}) : _client = client ?? NetworkClient();
  final NetworkClient _client;

  static Object? _data(Response<dynamic> r) => r.data is Map ? (r.data as Map)['data'] : null;

  Future<LocateResult> locate(GpsFix fix) async {
    final r = await _client.post<dynamic>(
      '/geo/locate',
      data: {'latitude': fix.latitude, 'longitude': fix.longitude, 'accuracyM': fix.accuracyM},
      options: Options(extra: {NetworkClient.noRetry: true}, receiveTimeout: const Duration(seconds: 15)),
    );
    return LocateResult.fromJson(_data(r));
  }

  Future<List<Place>> _list(String path, Map<String, dynamic> query) async {
    final r = await _client.get<dynamic>(path, queryParameters: query);
    final data = _data(r);
    return data is List ? data.map(Place.fromJson).whereType<Place>().toList() : const [];
  }

  Future<List<Place>> districts() => _list('/geo/districts', const {});
  Future<List<Place>> mandals(String districtId) => _list('/geo/mandals', {'districtId': districtId});
  Future<List<Place>> villages(String mandalId) => _list('/geo/villages', {'mandalId': mandalId});

  /// Saves the farmer's location. In onboarding it finishes the step; returns whether the place
  /// is inside Kissan Mithar's service area and the next onboarding step (null: all done).
  Future<({bool inCoverage, String? nextStep})> save(LocationChoice choice, {required bool onboarding}) async {
    final r = onboarding
        ? await _client.put<dynamic>('/farmers/me/onboarding', data: {'location': choice.toJson()})
        : await _client.put<dynamic>('/farmers/me/location', data: choice.toJson());
    final data = _data(r);
    final status = data is Map ? data['onboarding'] : null;
    final next = status is Map && status['completed'] != true ? status['nextStep'] : null;
    return (inCoverage: data is Map && data['inCoverage'] == true, nextStep: next is String ? next : null);
  }
}

final locationApiProvider = Provider<LocationApi>((ref) => LocationApi());
final deviceLocationProvider = Provider<DeviceLocation>((ref) => const DeviceLocation());
