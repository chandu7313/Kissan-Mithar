"""
RETIRED: legacy disease module.

The previous implementation never analysed the uploaded image. It picked a disease and a
hard-coded confidence (0.91-0.94) from the crop name alone, while its docstring claimed a
MobileNetV2 classifier. It was removed so that no caller can receive a fabricated diagnosis.

Use app.inference.crop_disease_engine.CropDiseaseEngine (POST /ml/disease/predict) instead.
A real image model is planned; see MODEL_EVALUATION.md.
"""


class PlantDiseaseDetectionModel:
    @classmethod
    def diagnose_image(cls, *_args, **_kwargs):
        raise RuntimeError(
            "PlantDiseaseDetectionModel was retired because it did not analyse images. "
            "Use CropDiseaseEngine.predict_disease instead."
        )
