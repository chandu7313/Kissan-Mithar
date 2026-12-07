import crypto from 'crypto';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/db.js';

function buildMlHeaders(pathOnly: string, isJson = true): Record<string, string> {
  const ts = String(Date.now());
  const payload = `ai-service:${ts}:POST:${pathOnly}`;
  const sig = crypto
    .createHmac('sha256', env.INTERNAL_SERVICE_SECRET)
    .update(payload)
    .digest('hex');

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'x-service-name': 'ai-service',
    'x-service-timestamp': ts,
    'x-service-signature': sig,
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

// ============================================================================
// 1. CROP RECOMMENDATION INTERFACES
// ============================================================================
export interface CropRecommendInput {
  N: number;
  P: number;
  K: number;
  ph: number;
  temperature: number;
  humidity: number;
  rainfall: number;
  soil_type?: string;
  location?: string;
  season?: string;
  farmerId?: string;
}

export interface CropItem {
  crop: string;
  confidence: number;
  description: string;
  seasonal_suitability?: string;
  soil_suitability?: string;
  agronomic_advisory?: string;
}

export interface CropRecommendResult {
  status: string;
  recommended_crops: CropItem[];
  alternative_crops: CropItem[];
  model_version: string;
  confidence: number | null;
  warnings: string[];
  relevant_input_conditions?: Record<string, any>;
}

// ============================================================================
// 2. SOIL & FERTILIZER INTELLIGENCE INTERFACES
// ============================================================================
export interface SoilAnalyzeInput {
  N: number;
  P: number;
  K: number;
  ph: number;
  ec?: number;
  organic_carbon?: number;
  soil_type?: string;
  soil_test_date?: string;
  location?: string;
  farmerId?: string;
}

export interface SoilAnalyzeResult {
  status: string;
  model_version: string;
  soil_summary: Record<string, any>;
  potential_deficiencies: Array<{
    nutrient: string;
    type: string;
    evidence: string;
    symptoms: string;
    correction: string;
  }>;
  expert_review_required: boolean;
  warnings: string[];
}

export interface FertilizerRecommendInput {
  crop_name: string;
  crop_growth_stage?: string;
  land_acres?: number;
  measured_n?: number;
  measured_p?: number;
  measured_k?: number;
  ph?: number;
  ec?: number;
  organic_carbon?: number;
  soil_texture?: string;
  previous_fertilizer_applications?: string;
  farmerId?: string;
}

export interface FertilizerRecommendResult {
  status: string;
  model_version: string;
  /** False unless N, P, K and pH were all supplied: doses are then general, not field-adjusted. */
  soil_test_supplied?: boolean;
  /** Present when status is 'unsupported_crop'. */
  supported_crops?: string[];
  soil_summary: Record<string, any>;
  potential_deficiencies: Array<any>;
  nutrient_recommendations: Array<{
    nutrient: string;
    stcr_adjusted_dose_per_acre_kg: number;
    total_field_requirement_kg: number;
    adjustment_rationale: string;
  }>;
  schedule: Array<{
    stage: string;
    timing: string;
    fertilizers: Array<any>;
    micronutrient_addition?: string;
    foliar_spray?: string;
  }>;
  fertilizer_options: Array<{
    product_name: string;
    sku: string;
    brand: string;
    category: string;
    total_quantity_needed: string;
    estimated_cost_inr: number;
  }>;
  expert_review_required: boolean;
  warnings: string[];
}

// ============================================================================
// 3. CROP DISEASE VISION INTERFACES
// ============================================================================
export interface DiseasePredictInput {
  imageBase64?: string;
  crop_name?: string;
  growth_stage?: string;
  farmer_symptoms?: string;
  location?: string;
  farmerId?: string;
}

export interface DiseasePredictResult {
  /** "success" = preliminary diagnosis present; "no_diagnosis" = the engine declined to guess. */
  status: string;
  diagnosis_available?: boolean;
  no_diagnosis_reason?: string | null;
  validation_status?: string;
  next_steps?: string[];
  model_version: string;
  predicted_condition: string;
  disease_name: string;
  crop: string;
  causal_organism: string;
  confidence: number;
  severity: string;
  alternative_possibilities: Array<{
    condition: string;
    confidence: number;
    causal?: string;
  }>;
  visible_observations: string[];
  recommended_verification: string;
  expert_escalation_status: boolean;
  chemical_treatment: string;
  organic_treatment: string;
  preventative_measures: string;
  image_quality_metadata?: Record<string, any>;
  limitations_and_disclaimers: string;
  warnings: string[];
}

// ============================================================================
// 4. HARVEST YIELD PREDICTION INTERFACES
// ============================================================================
export interface YieldPredictInput {
  crop: string;
  land_acres: number;
  district?: string;
  irrigation_type?: string;
  soil_type?: string;
  seasonal_rainfall_mm?: number;
  temperature_c?: number;
  fertilizer_applied_kg_per_acre?: number;
  ph?: number;
  sowing_date?: string;
  season?: string;
  farmerId?: string;
}

export interface YieldPredictResult {
  status: string;
  model_version: string;
  crop: string;
  district: string;
  cultivated_land_acres: number;
  estimated_yield_per_acre_quintals: number;
  total_estimated_production_quintals: number;
  prediction_range: {
    min: number;
    max: number;
    unit: string;
  };
  confidence_interval_90: string;
  benchmark_district_average_quintals: number;
  important_contributing_factors: Array<{
    factor: string;
    status: string;
    impact: string;
    weight: number;
  }>;
  optimization_suggestions: string[];
  prediction_limitations: string[];
  warnings: string[];
}

// ============================================================================
// 5. SMART IRRIGATION INTERFACES
// ============================================================================
export interface IrrigationRecommendInput {
  crop: string;
  growth_stage?: string;
  soil_type?: string;
  soil_moisture_pct?: number;
  temperature_c?: number;
  humidity_pct?: number;
  rainfall_past_48h_mm?: number;
  forecast_rain_48h_mm?: number;
  farm_location?: string;
  irrigation_method?: string;
  land_acres?: number;
  farmerId?: string;
}

export interface IrrigationRecommendResult {
  status: string;
  model_version: string;
  crop: string;
  growth_stage: string;
  soil_type: string;
  farm_location: string;
  irrigation_method: string;
  irrigation_needed: boolean;
  urgency: string;
  assessment_summary: string;
  soil_water_balance: Record<string, any>;
  water_requirement: {
    net_irrigation_depth_mm: number;
    gross_irrigation_depth_mm: number;
    litres_per_acre: number;
    total_litres_for_field: number;
    recommended_runtime_hours: number;
  };
  suggested_timing: string;
  rainfall_warnings: string[];
  uncertainty_and_limitations: string[];
  warnings: string[];
}

/**
 * Thrown when the KM 360 ML microservice cannot be reached or returns an error.
 * Callers must tell the farmer the prediction is unavailable. They must never substitute
 * a locally invented "baseline" prediction.
 */
/**
 * The registry's accuracy column is required, but no KM 360 model has been evaluated on real field data
 * (their reported scores come from generated training data; see KM_360/DATASET_SOURCES.md).
 * 0 means "no real-world accuracy measured". Never store a synthetic-data score here.
 */
const NO_MEASURED_ACCURACY = 0;

export class MLServiceUnavailableError extends Error {
  constructor(public readonly model: string, cause?: string) {
    super(`${model} is temporarily unavailable${cause ? `: ${cause}` : ''}`);
    this.name = 'MLServiceUnavailableError';
  }
}

// ============================================================================
// CENTRAL MACHINE LEARNING SERVICE CLIENT
// ============================================================================
export class MLService {
  private static async getOrRegisterModel(
    modelDomain: string,
    modelVersion: string,
    name: string,
    framework: string,
    accuracy: number,
    features: string[]
  ): Promise<string | null> {
    try {
      const modelKey = `${modelDomain}_${modelVersion}`;
      let model = await prisma.mLModelRegistry.findUnique({
        where: { modelKey },
      });

      if (!model) {
        model = await prisma.mLModelRegistry.create({
          data: {
            modelKey,
            name,
            version: modelVersion,
            framework,
            artifactPath: `models/${modelDomain}/${modelVersion}/pipeline.joblib`,
            accuracyMetric: accuracy,
            features,
            isActive: true,
          },
        });
      }
      return model.id;
    } catch (err: any) {
      logger.warn(`Could not register or query MLModelRegistry: ${err.message}`);
      return null;
    }
  }

  private static async logPredictionAudit(
    modelId: string | null,
    farmerId: string | undefined,
    sanitizedFeatures: Record<string, any>,
    outputLabel: string,
    confidence: number | undefined,
    latencyMs: number
  ): Promise<void> {
    if (!modelId) return;

    try {
      await prisma.predictionAuditLog.create({
        data: {
          modelId,
          farmerId: farmerId || null,
          // The column is NOT NULL: 0 plus this flag means "the model reported no confidence".
          inputFeatures: { ...sanitizedFeatures, _confidenceReported: confidence !== undefined },
          outputLabel,
          confidence: confidence ?? 0,
          latencyMs,
        },
      });
    } catch (err: any) {
      logger.warn(`Failed to write PredictionAuditLog: ${err.message}`);
    }
  }

  // --- MODEL 1: CROP RECOMMENDATION ---
  static async recommendCrop(input: CropRecommendInput): Promise<CropRecommendResult> {
    const startTime = Date.now();
    const targetUrl = `${env.ML_SERVICE_URL}/ml/crop/recommend`;
    const payload = {
      N: input.N, P: input.P, K: input.K, ph: input.ph,
      temperature: input.temperature, humidity: input.humidity, rainfall: input.rainfall,
      soil_type: input.soil_type, location: input.location, season: input.season,
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: buildMlHeaders('/ml/crop/recommend'),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const result: CropRecommendResult = (await response.json()) as CropRecommendResult;
      const latencyMs = Date.now() - startTime;

      const topCrop = result.recommended_crops?.[0]?.crop || 'Unknown';
      this.getOrRegisterModel(
        'crop_recommendation', result.model_version || 'v1.2.0',
        'Crop Recommendation Ensemble', 'RandomForest-XGBoost', NO_MEASURED_ACCURACY,
        ['N', 'P', 'K', 'temperature', 'humidity', 'ph', 'rainfall']
      ).then((modelId) => this.logPredictionAudit(modelId, input.farmerId, payload, topCrop, result.confidence ?? undefined, latencyMs))
      .catch((e) => logger.debug(`Audit log error: ${e.message}`));

      return result;
    } catch (error: any) {
      logger.error(`Crop ML connection error: ${error.message}. No fallback prediction is generated.`);
      throw new MLServiceUnavailableError('Crop recommendation', error.message);
    }
  }

  // --- MODEL 2A: SOIL ANALYSIS ---
  static async analyzeSoil(input: SoilAnalyzeInput): Promise<SoilAnalyzeResult> {
    const startTime = Date.now();
    const targetUrl = `${env.ML_SERVICE_URL}/ml/soil/analyze`;
    const payload = {
      N: input.N, P: input.P, K: input.K, ph: input.ph,
      ec: input.ec, organic_carbon: input.organic_carbon,
      soil_type: input.soil_type, soil_test_date: input.soil_test_date, location: input.location
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: buildMlHeaders('/ml/soil/analyze'),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const result: SoilAnalyzeResult = (await response.json()) as SoilAnalyzeResult;
      const latencyMs = Date.now() - startTime;

      this.getOrRegisterModel(
        'soil_fertilizer', result.model_version || 'v1.0.0',
        'Soil Health Card Analysis Engine', 'GradientBoosting-SHC', NO_MEASURED_ACCURACY,
        ['N', 'P', 'K', 'ph', 'ec', 'organic_carbon']
      ).then((modelId) => this.logPredictionAudit(modelId, input.farmerId, payload, result.soil_summary?.predicted_fertility_tier || 'Analysis', undefined, latencyMs))
      .catch((e) => logger.debug(`Audit log error: ${e.message}`));

      return result;
    } catch (error: any) {
      logger.error(`Soil ML error: ${error.message}. No fallback prediction is generated.`);
      throw new MLServiceUnavailableError('Soil analysis', error.message);
    }
  }

  // --- MODEL 2B: FERTILIZER RECOMMENDATION ---
  static async recommendFertilizer(input: FertilizerRecommendInput): Promise<FertilizerRecommendResult> {
    const startTime = Date.now();
    const targetUrl = `${env.ML_SERVICE_URL}/ml/fertilizer/recommend`;
    const payload = {
      crop_name: input.crop_name,
      crop_growth_stage: input.crop_growth_stage,
      land_acres: input.land_acres,
      measured_n: input.measured_n,
      measured_p: input.measured_p,
      measured_k: input.measured_k,
      ph: input.ph,
      ec: input.ec,
      organic_carbon: input.organic_carbon,
      soil_texture: input.soil_texture,
      previous_fertilizer_applications: input.previous_fertilizer_applications
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: buildMlHeaders('/ml/fertilizer/recommend'),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const result: FertilizerRecommendResult = (await response.json()) as FertilizerRecommendResult;
      const latencyMs = Date.now() - startTime;

      this.getOrRegisterModel(
        'soil_fertilizer', result.model_version || 'v1.0.0',
        'Crop Fertilizer STCR Engine', 'ICAR-PJTSAU-STCR', NO_MEASURED_ACCURACY,
        ['crop_name', 'measured_n', 'measured_p', 'measured_k', 'land_acres']
      ).then((modelId) => this.logPredictionAudit(modelId, input.farmerId, payload, `${input.crop_name} Fertilizer Plan`, undefined, latencyMs))
      .catch((e) => logger.debug(`Audit log error: ${e.message}`));

      return result;
    } catch (error: any) {
      logger.error(`Fertilizer ML error: ${error.message}. No fallback prediction is generated.`);
      throw new MLServiceUnavailableError('Fertilizer recommendation', error.message);
    }
  }

  // --- MODEL 3: CROP DISEASE DIAGNOSIS ---
  static async predictDisease(input: DiseasePredictInput): Promise<DiseasePredictResult> {
    const startTime = Date.now();
    const targetUrl = `${env.ML_SERVICE_URL}/ml/disease/predict`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const formData = new FormData();
      if (input.imageBase64) {
        const buffer = Buffer.from(input.imageBase64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
        const blob = new Blob([buffer], { type: 'image/jpeg' });
        formData.append('file', blob, 'leaf.jpg');
      }
      if (input.crop_name) formData.append('crop_name', input.crop_name);
      if (input.growth_stage) formData.append('growth_stage', input.growth_stage);
      if (input.farmer_symptoms) formData.append('farmer_symptoms', input.farmer_symptoms);
      if (input.location) formData.append('location', input.location);

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: buildMlHeaders('/ml/disease/predict', false),
        body: formData,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const result: DiseasePredictResult = (await response.json()) as DiseasePredictResult;
      const latencyMs = Date.now() - startTime;

      this.getOrRegisterModel(
        'crop_disease', result.model_version || 'v1.0.0',
        'Crop Disease & Pest Vision Classifier', 'RandomForest-CV', NO_MEASURED_ACCURACY,
        ['vision_features_8d', 'crop', 'symptoms']
      ).then((modelId) => this.logPredictionAudit(modelId, input.farmerId, { crop: input.crop_name, symptoms: input.farmer_symptoms }, result.predicted_condition, result.confidence, latencyMs))
      .catch((e) => logger.debug(`Audit log error: ${e.message}`));

      return result;
    } catch (error: any) {
      // Never invent a diagnosis when the ML service is unreachable.
      logger.error(`Disease ML error: ${error.message}. Returning no_diagnosis.`);
      return {
        status: 'no_diagnosis',
        diagnosis_available: false,
        no_diagnosis_reason: 'SERVICE_UNAVAILABLE',
        validation_status: 'UNVALIDATED_PROTOTYPE',
        model_version: 'unavailable',
        predicted_condition: 'Unable to diagnose',
        disease_name: 'Unable to diagnose',
        crop: input.crop_name || 'Crop',
        causal_organism: 'Unknown',
        confidence: 0,
        severity: 'UNKNOWN',
        alternative_possibilities: [],
        visible_observations: [],
        recommended_verification: 'The diagnosis service is temporarily unavailable. Please show the affected leaves to your nearest Agricultural Extension Officer (AEO) or KVK.',
        next_steps: [
          'Take a clear photo of the affected leaf in daylight and try again later.',
          'Contact your nearest Agricultural Extension Officer (AEO) or Krishi Vigyan Kendra (KVK).',
        ],
        expert_escalation_status: true,
        chemical_treatment: '',
        organic_treatment: '',
        preventative_measures: '',
        limitations_and_disclaimers: 'DISCLAIMER: No diagnosis was made. Consult a local agronomist before spraying any chemical.',
        warnings: ['Diagnosis service unreachable; no diagnosis was generated.'],
      };
    }
  }

  // --- MODEL 4: HARVEST YIELD PREDICTION ---
  static async predictYield(input: YieldPredictInput): Promise<YieldPredictResult> {
    const startTime = Date.now();
    const targetUrl = `${env.ML_SERVICE_URL}/ml/yield/predict`;
    const payload = {
      crop: input.crop,
      land_acres: input.land_acres,
      district: input.district,
      irrigation_type: input.irrigation_type,
      soil_type: input.soil_type,
      seasonal_rainfall_mm: input.seasonal_rainfall_mm,
      temperature_c: input.temperature_c,
      fertilizer_applied_kg_per_acre: input.fertilizer_applied_kg_per_acre,
      ph: input.ph,
      sowing_date: input.sowing_date,
      season: input.season
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: buildMlHeaders('/ml/yield/predict'),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const result: YieldPredictResult = (await response.json()) as YieldPredictResult;
      const latencyMs = Date.now() - startTime;

      this.getOrRegisterModel(
        'crop_yield', result.model_version || 'v1.0.0',
        'Crop Harvest Yield Regressor', 'GradientBoostingRegressor', NO_MEASURED_ACCURACY,
        ['crop', 'district', 'acres', 'irrigation', 'rainfall', 'fertilizer', 'ph']
      ).then((modelId) => this.logPredictionAudit(modelId, input.farmerId, payload, `${result.estimated_yield_per_acre_quintals} Q/acre`, undefined, latencyMs))
      .catch((e) => logger.debug(`Audit log error: ${e.message}`));

      return result;
    } catch (error: any) {
      logger.error(`Yield ML error: ${error.message}. No fallback prediction is generated.`);
      throw new MLServiceUnavailableError('Yield prediction', error.message);
    }
  }

  // --- MODEL 5: SMART IRRIGATION RECOMMENDATION ---
  static async recommendIrrigation(input: IrrigationRecommendInput): Promise<IrrigationRecommendResult> {
    const startTime = Date.now();
    const targetUrl = `${env.ML_SERVICE_URL}/ml/irrigation/recommend`;
    const payload = {
      crop: input.crop,
      growth_stage: input.growth_stage,
      soil_type: input.soil_type,
      soil_moisture_pct: input.soil_moisture_pct,
      temperature_c: input.temperature_c,
      humidity_pct: input.humidity_pct,
      rainfall_past_48h_mm: input.rainfall_past_48h_mm,
      forecast_rain_48h_mm: input.forecast_rain_48h_mm,
      farm_location: input.farm_location,
      irrigation_method: input.irrigation_method,
      land_acres: input.land_acres
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: buildMlHeaders('/ml/irrigation/recommend'),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const result: IrrigationRecommendResult = (await response.json()) as IrrigationRecommendResult;
      const latencyMs = Date.now() - startTime;

      this.getOrRegisterModel(
        'smart_irrigation', result.model_version || 'v1.0.0',
        'Smart Irrigation Recommendation Engine', 'FAO-56-GradientBoosting', NO_MEASURED_ACCURACY,
        ['crop', 'growth_stage', 'soil_type', 'moisture', 'temperature', 'forecast_rain']
      ).then((modelId) => this.logPredictionAudit(modelId, input.farmerId, payload, result.irrigation_needed ? 'Irrigation Needed' : 'No Irrigation', undefined, latencyMs))
      .catch((e) => logger.debug(`Audit log error: ${e.message}`));

      return result;
    } catch (error: any) {
      logger.error(`Irrigation ML error: ${error.message}. No fallback prediction is generated.`);
      throw new MLServiceUnavailableError('Irrigation recommendation', error.message);
    }
  }
}
