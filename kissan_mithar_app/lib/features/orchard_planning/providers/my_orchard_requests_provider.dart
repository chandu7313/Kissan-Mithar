import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/network_client.dart';

/// The expert's finished plan for one request (the `OrchardReport` row), exactly as stored.
class OrchardPlanReport {
  final String summary;
  final List<OrchardVariety> varieties;
  final double? rowSpacingMeters;
  final double? plantSpacingMeters;
  final int? totalPlants;
  final String waterRequirement;
  final String soilTreatment;
  final String? fertilizerSchedule;
  final String pestControl;
  final double estimatedBudget;
  final String? projectedRoi;
  final String? implementationTimeline;
  final String? governmentSchemes;
  final String? maintenanceCalendar;
  final String? pdfUrl;

  const OrchardPlanReport({
    required this.summary,
    required this.varieties,
    this.rowSpacingMeters,
    this.plantSpacingMeters,
    this.totalPlants,
    required this.waterRequirement,
    required this.soilTreatment,
    this.fertilizerSchedule,
    required this.pestControl,
    required this.estimatedBudget,
    this.projectedRoi,
    this.implementationTimeline,
    this.governmentSchemes,
    this.maintenanceCalendar,
    this.pdfUrl,
  });

  factory OrchardPlanReport.fromJson(Map<String, dynamic> json) {
    final layout = json['plantationLayout'] is Map ? Map<String, dynamic>.from(json['plantationLayout'] as Map) : const <String, dynamic>{};
    String? text(String key) {
      final v = json[key];
      return v is String && v.trim().isNotEmpty ? v.trim() : null;
    }

    return OrchardPlanReport(
      summary: text('summary') ?? '',
      varieties: [
        for (final v in (json['recommendedVarieties'] as List? ?? const []))
          if (v is Map) OrchardVariety.fromJson(Map<String, dynamic>.from(v)),
      ],
      rowSpacingMeters: (layout['rowSpacingMeters'] as num?)?.toDouble(),
      plantSpacingMeters: (layout['plantSpacingMeters'] as num?)?.toDouble(),
      totalPlants: (layout['totalPlantsEstimate'] as num?)?.toInt(),
      waterRequirement: text('waterRequirement') ?? '',
      soilTreatment: text('soilTreatment') ?? '',
      fertilizerSchedule: text('fertilizerSchedule'),
      pestControl: text('pestControl') ?? '',
      estimatedBudget: (json['estimatedBudget'] as num?)?.toDouble() ?? 0,
      projectedRoi: text('projectedRoi'),
      implementationTimeline: text('implementationTimeline'),
      governmentSchemes: text('governmentSchemes'),
      maintenanceCalendar: text('maintenanceCalendar'),
      pdfUrl: text('pdfUrl'),
    );
  }
}

class OrchardVariety {
  final String crop;
  final String variety;
  final String yieldPerAcre;
  final String plantingSeason;

  const OrchardVariety({required this.crop, required this.variety, required this.yieldPerAcre, required this.plantingSeason});

  factory OrchardVariety.fromJson(Map<String, dynamic> json) => OrchardVariety(
        crop: '${json['crop'] ?? ''}'.trim(),
        variety: '${json['variety'] ?? ''}'.trim(),
        yieldPerAcre: '${json['yieldPerAcre'] ?? ''}'.trim(),
        plantingSeason: '${json['plantingSeason'] ?? ''}'.trim(),
      );

  /// "Mango (Kesar)" or just "Mango" when there is no variety.
  String get label => variety.isEmpty ? crop : '$crop ($variety)';
}

/// One of the signed-in farmer's own Crop and Orchard Planning requests, as the server holds it.
class MyOrchardRequest {
  final String id;
  final String status;
  final DateTime? submittedAt;
  final String landSize;
  final String soilType;
  final bool hasMap;
  final String? expertName;
  final OrchardPlanReport? report;

  const MyOrchardRequest({
    required this.id,
    required this.status,
    this.submittedAt,
    this.landSize = '',
    this.soilType = '',
    this.hasMap = false,
    this.expertName,
    this.report,
  });

  /// 0: Submitted, 1: Under Review, 2: Expert Assigned, 3: Plan Ready, 4: Completed.
  int get stage {
    switch (status) {
      case 'UNDER_REVIEW':
        return 1;
      case 'EXPERT_ASSIGNED':
        return 2;
      case 'PLAN_READY':
        return 3;
      case 'COMPLETED':
        return 4;
      default:
        return 0;
    }
  }

  /// The plan can be shown once the expert has delivered a report.
  bool get hasPlan => report != null && stage >= 3;

  /// Short, human-friendly reference shown to the farmer (the full id is a UUID).
  String get shortId => id.length <= 8 ? id.toUpperCase() : id.substring(0, 8).toUpperCase();

  factory MyOrchardRequest.fromJson(Map<String, dynamic> json) {
    final land = json['landDetails'] is Map ? Map<String, dynamic>.from(json['landDetails'] as Map) : const <String, dynamic>{};
    final expert = json['expert'];
    final report = json['report'];
    final map = json['surveyMapUrl'];
    return MyOrchardRequest(
      id: '${json['id'] ?? ''}',
      status: '${json['status'] ?? 'SUBMITTED'}',
      submittedAt: DateTime.tryParse('${json['submittedAt']}')?.toLocal(),
      landSize: '${land['size'] ?? ''}',
      soilType: '${land['soilType'] ?? ''}',
      hasMap: map is String && map.isNotEmpty,
      expertName: expert is Map && expert['name'] is String ? expert['name'] as String : null,
      report: report is Map ? OrchardPlanReport.fromJson(Map<String, dynamic>.from(report)) : null,
    );
  }
}

/// Parses the `/orchard-requests/my-requests` response body; anything that is not a confirmed list is an error.
List<MyOrchardRequest> parseMyOrchardRequests(dynamic body) {
  if (body is Map<String, dynamic> && body['success'] == true && body['data'] is List) {
    return [
      for (final item in body['data'] as List)
        if (item is Map) MyOrchardRequest.fromJson(Map<String, dynamic>.from(item)),
    ];
  }
  throw StateError('Unexpected response while loading your orchard requests');
}

/// The farmer's own requests, newest first. Refresh with `ref.invalidate(myOrchardRequestsProvider)`.
final myOrchardRequestsProvider = FutureProvider.autoDispose<List<MyOrchardRequest>>((ref) async {
  final res = await NetworkClient().get<dynamic>('/orchard-requests/my-requests', queryParameters: {'limit': 20});
  return parseMyOrchardRequests(res.data);
});
