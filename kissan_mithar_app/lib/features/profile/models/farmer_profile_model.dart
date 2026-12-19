class FarmerProfile {
  final String id;
  final String name;
  final String phoneNumber;
  final String? photoUrl;
  final String village;
  final String district;
  final String stateName;
  final double landAcres;
  final String primaryCrop;
  final String languageCode;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const FarmerProfile({
    required this.id,
    required this.name,
    required this.phoneNumber,
    this.photoUrl,
    required this.village,
    required this.district,
    required this.stateName,
    required this.landAcres,
    required this.primaryCrop,
    this.languageCode = 'en',
    this.createdAt,
    this.updatedAt,
  });

  factory FarmerProfile.initialMock() {
    return FarmerProfile(
      id: 'FARMER-RAM-001',
      name: 'RAM',
      phoneNumber: '+919900112233',
      photoUrl: null,
      village: 'Siddipet',
      district: 'Siddipet',
      stateName: 'Telangana',
      landAcres: 5.5,
      primaryCrop: 'Paddy',
      languageCode: 'en',
      createdAt: DateTime.now().subtract(const Duration(days: 90)),
      updatedAt: DateTime.now(),
    );
  }

  factory FarmerProfile.fromJson(Map<String, dynamic> json) {
    final createdRaw = json['createdAt'] ?? json['created_at'];
    final updatedRaw = json['updatedAt'] ?? json['updated_at'];
    return FarmerProfile(
      id: json['id']?.toString() ?? 'FARMER-RAM-001',
      name: json['name']?.toString() ?? 'RAM',
      phoneNumber: json['phoneNumber']?.toString() ??
          json['phone_number']?.toString() ??
          json['phone']?.toString() ??
          '',
      photoUrl: json['photoUrl']?.toString() ??
          json['photo_url']?.toString() ??
          json['avatar_url']?.toString(),
      village: json['village']?.toString() ?? '',
      district: json['district']?.toString() ?? '',
      stateName: json['state']?.toString() ?? json['state_name']?.toString() ?? '',
      landAcres: (json['landAcres'] as num?)?.toDouble() ??
          (json['land_acres'] as num?)?.toDouble() ??
          (json['land_size'] as num?)?.toDouble() ??
          0.0,
      primaryCrop: json['primaryCrop']?.toString() ??
          json['primary_crop']?.toString() ??
          '',
      languageCode: json['languageCode']?.toString() ??
          json['language_code']?.toString() ??
          json['language']?.toString() ??
          'en',
      createdAt: createdRaw != null
          ? DateTime.tryParse(createdRaw.toString())
          : null,
      updatedAt: updatedRaw != null
          ? DateTime.tryParse(updatedRaw.toString())
          : null,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'name': name,
      'phone_number': phoneNumber,
      'photo_url': photoUrl,
      'village': village,
      'district': district,
      'state': stateName,
      'land_acres': landAcres,
      'primary_crop': primaryCrop,
      'language_code': languageCode,
      'updated_at': DateTime.now().toIso8601String(),
    };
  }

  FarmerProfile copyWith({
    String? id,
    String? name,
    String? phoneNumber,
    String? photoUrl,
    bool clearPhoto = false,
    String? village,
    String? district,
    String? stateName,
    double? landAcres,
    String? primaryCrop,
    String? languageCode,
    DateTime? createdAt,
    DateTime? updatedAt,
  }) {
    return FarmerProfile(
      id: id ?? this.id,
      name: name ?? this.name,
      phoneNumber: phoneNumber ?? this.phoneNumber,
      photoUrl: clearPhoto ? null : (photoUrl ?? this.photoUrl),
      village: village ?? this.village,
      district: district ?? this.district,
      stateName: stateName ?? this.stateName,
      landAcres: landAcres ?? this.landAcres,
      primaryCrop: primaryCrop ?? this.primaryCrop,
      languageCode: languageCode ?? this.languageCode,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}
