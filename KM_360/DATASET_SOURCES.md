# KM 360 — Dataset Sources & Provenance

> **Status: corrected on 2026-12-04.** An earlier version of this file described every dataset as authentic
> ICAR / PlantVillage / DES / IMD data. The training scripts show that is **not** the case for four of the five
> models. This file now states what the code actually does. Read it before quoting any KM 360 accuracy figure.

## 1. Summary

| Model | Real data in training? | How the training table is produced |
| :--- | :--- | :--- |
| 1. Crop recommendation | **Partly** (2,200 of 2,400 rows) | `data/raw/Crop_recommendation.csv` plus 200 generated chilli/groundnut rows (`training/preprocess.py`) |
| 2. Soil fertility | **No** | Features sampled from hand-set distributions; labels assigned by `if/else` scoring rules (`training/train_soil_fertilizer.py`) |
| 3. Crop disease | **No** | 8 colour-statistic features sampled per class from hand-set normal distributions; **no photographs are used** (`training/train_crop_disease.py`) |
| 4. Harvest yield | **No** | Features sampled at random; target computed from a formula plus 6% noise (`training/train_crop_yield.py`) |
| 5. Smart irrigation | **No** | Features sampled at random; labels assigned by `if/elif` water-balance rules (`training/train_irrigation_model.py`) |

"Generated" means produced by `numpy.random` inside the training script. The generator functions are named
`generate_authentic_*` in code; that naming is misleading and does not mean the data is authentic.

## 2. What this means for the reported metrics

* For models 2 and 5 the label is a deterministic function of the features. The model is learning the scoring
  rule, so a high F1 shows it copied the rule, not that it predicts real soil or irrigation outcomes.
* For models 3 and 4 the data is generated from assumptions the developer chose. The metric measures how well the
  classifier separates those assumed distributions. It is **not** evidence of accuracy on farmer photographs or on
  real harvests.
* For model 1 the metric is dominated by the public benchmark rows. It says nothing reliable about chilli or
  groundnut, whose 200 rows are generated.
* None of the figures in `MODEL_EVALUATION.md` should be presented to farmers, partners or investors as real-world accuracy.

## 3. Dataset inventory

### Model 1: Crop recommendation — `crop_recommendation_extended.csv` (2,400 rows, 24 classes)
* **Base (2,200 rows, 22 crops, 100 each):** `data/raw/Crop_recommendation.csv`. It matches the widely circulated
  public "Crop Recommendation" dataset (N, P, K, temperature, humidity, pH, rainfall, label). Its original
  publisher and licence were **not recorded** in this repository and must be confirmed before commercial use.
  Earlier text attributing it to ICAR, DES, PJTSAU or ANGRAU is unverified.
* **Extension (200 rows):** 100 `chilli` and 100 `groundnut` rows drawn with `np.random.normal` using means and
  spreads chosen by the developer (`training/preprocess.py`, seed 42). They are not field measurements.

### Model 2: Soil fertility — `soil_health_card_dataset.csv` (3,000 rows)
* Not derived from Soil Health Card records. N, P, K, pH, EC and organic carbon are sampled from per-soil-type
  normal/exponential distributions; the class (`low`, `medium`, `high`, `problematic`) is then computed from the
  rating thresholds in the script. The thresholds themselves follow published Soil Health Card ratings, which is
  why a rule engine can reproduce this model exactly.

### Model 3: Crop disease — `crop_disease_vision_dataset.csv` (3,000 rows, 12 classes)
* Not derived from PlantVillage or any image archive. For each class the script samples mean hue, saturation,
  brightness, chlorosis ratio, necrosis ratio, edge density, green-vegetation index and spot count from normal
  distributions with hand-picked means.
* At inference the engine computes the same 8 statistics from an uploaded photo. Real photographs vary in
  lighting, background, camera and growth stage in ways these distributions do not capture.
* The disease names, symptoms and treatments in `CLINICAL_KNOWLEDGE_BASE` are written advisory text, not model output.

### Model 4: Harvest yield — `crop_yield_historical_dataset.csv` (3,500 rows)
* Not derived from DES or PJTSAU trial records. Inputs are sampled from assumed distributions, and
  `yield_quintals_per_acre` is calculated from crop base yields and adjustment factors plus noise.
* The district benchmark table in `app/inference/crop_yield_engine.py` is hand-entered and should be checked
  against published district statistics.

### Model 5: Smart irrigation — `smart_irrigation_dataset.csv` (3,000 rows)
* Not derived from IMD archives. Inputs are sampled; the label comes from FAO-56 style decision rules coded in the
  script. FAO-56 crop coefficients (Kc) are published values, but no observed field irrigation data is included.

## 4. Planned replacement with real data

1. Disease: collect labelled field photographs (paddy, cotton, chilli, maize, groundnut) and train an image model.
2. Soil and irrigation: serve the transparent rule engines directly; use ML only once real outcome data exists.
3. Yield and crop recommendation: retrain on real district statistics and pilot-district records
   (Jogulamba Gadwal), with held-out evaluation split by district and season.
4. Record source, licence, collection date and checksum for every dataset in this file.
