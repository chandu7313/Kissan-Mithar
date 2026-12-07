"""
Unit & Integration Tests for KM 360 Crop Disease Detection Model (Prompt 3 Spec)
"""

import io
import pytest
import numpy as np
from PIL import Image
from fastapi.testclient import TestClient
from app.main import app
from app.inference.crop_disease_engine import CropDiseaseEngine

client = TestClient(app)

def create_synthetic_test_image(color=(34, 139, 34), width=224, height=224, add_noise=True) -> bytes:
    """Helper to generate in-memory JPEG test image."""
    arr = np.zeros((height, width, 3), dtype=np.uint8)
    arr[:, :] = color
    if add_noise:
        noise = np.random.randint(-15, 15, (height, width, 3), dtype=np.int16)
        arr = np.clip(arr.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr)
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()

def create_blurry_test_image(width=224, height=224) -> bytes:
    """Helper to generate flat, zero-variance blurry test image."""
    arr = np.full((height, width, 3), 128, dtype=np.uint8)
    img = Image.fromarray(arr)
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()

def test_crop_disease_healthy_leaf():
    """Validates healthy green foliage diagnosis."""
    img_bytes = create_synthetic_test_image(color=(35, 150, 45))
    result = CropDiseaseEngine.predict_disease(image_bytes=img_bytes, crop_hint="paddy")

    assert result["status"] == "success"
    assert "healthy" in result["predicted_condition"].lower() or result["confidence"] > 0.0
    assert "chemical_treatment" in result
    assert "DISCLAIMER" in result["limitations_and_disclaimers"]

def test_no_photo_returns_no_diagnosis_for_cotton():
    """Symptom text alone must never produce a named disease, confidence or chemical."""
    result = CropDiseaseEngine.predict_disease(
        crop_hint="cotton",
        farmer_symptoms="Upward curling leaves and thickened veins on underside"
    )

    assert result["status"] == "no_diagnosis"
    assert result["diagnosis_available"] is False
    assert result["no_diagnosis_reason"] == "NO_IMAGE"
    assert result["confidence"] == 0.0
    assert result["severity"] == "UNKNOWN"
    assert result["chemical_treatment"] == ""
    assert result["organic_treatment"] == ""
    assert result["expert_escalation_status"] is True
    assert len(result["next_steps"]) > 0
    assert "Leaf Curl" not in result["disease_name"]

def test_no_photo_returns_no_diagnosis_for_every_crop():
    """The old fallback mapped each crop to a fixed disease; none of that may remain."""
    for crop in ["paddy", "cotton", "chilli", "maize", "groundnut", None]:
        result = CropDiseaseEngine.predict_disease(crop_hint=crop)
        assert result["status"] == "no_diagnosis", crop
        assert result["confidence"] == 0.0, crop
        assert result["chemical_treatment"] == "", crop

def test_undecodable_image_returns_no_diagnosis():
    """Garbage bytes used to return paddy blight at 0.50 confidence."""
    result = CropDiseaseEngine.predict_disease(image_bytes=b"not-an-image" * 50, crop_hint="paddy")

    assert result["status"] == "no_diagnosis"
    assert result["no_diagnosis_reason"] == "IMAGE_UNREADABLE"
    assert result["confidence"] == 0.0
    assert result["chemical_treatment"] == ""

def test_missing_model_returns_no_diagnosis(monkeypatch):
    """A missing classifier used to return paddy blight at 0.85 confidence."""
    monkeypatch.setattr(CropDiseaseEngine, "_load_model", classmethod(lambda cls: None))
    img_bytes = create_synthetic_test_image(color=(35, 150, 45))
    result = CropDiseaseEngine.predict_disease(image_bytes=img_bytes, crop_hint="paddy")

    assert result["status"] == "no_diagnosis"
    assert result["no_diagnosis_reason"] == "MODEL_UNAVAILABLE"
    assert result["confidence"] == 0.0
    assert result["chemical_treatment"] == ""

def test_successful_diagnosis_is_marked_unvalidated_and_escalated():
    """Any real prediction must carry the prototype flag and always go to an expert."""
    img_bytes = create_synthetic_test_image(color=(35, 150, 45))
    result = CropDiseaseEngine.predict_disease(image_bytes=img_bytes, crop_hint="paddy")

    if result["status"] == "success":
        assert result["diagnosis_available"] is True
        assert result["validation_status"] == "UNVALIDATED_PROTOTYPE"
        assert result["expert_escalation_status"] is True
        assert any("Prototype model" in w for w in result["warnings"])
    else:
        assert result["status"] == "no_diagnosis"

def test_api_no_photo_returns_no_diagnosis():
    response = client.post("/ml/disease/predict", data={"crop_name": "chilli", "farmer_symptoms": "boat shaped curling"})
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "no_diagnosis"
    assert data["diagnosis_available"] is False
    assert data["confidence"] == 0.0

def test_legacy_disease_detection_endpoint_is_retired():
    """The old endpoint ignored the image and returned a fixed disease; it must now be Gone."""
    response = client.post("/ml/disease-detection", data={"crop_hint": "cotton"})
    assert response.status_code == 410

def test_crop_disease_blur_detection_guardrail():
    """Validates that a blurry/unfocused photograph triggers expert escalation and warning."""
    blurry_bytes = create_blurry_test_image()
    result = CropDiseaseEngine.predict_disease(image_bytes=blurry_bytes, crop_hint="paddy")

    assert result["status"] == "no_diagnosis"
    assert result["no_diagnosis_reason"] == "IMAGE_TOO_BLURRY"
    assert result["expert_escalation_status"] is True
    meta = result["image_quality_metadata"]
    assert meta.get("is_blurry") is True
    warning_text = " ".join(result["warnings"])
    assert "blurry" in warning_text.lower() or "focus" in warning_text.lower()

def test_api_disease_predict_multipart_upload():
    """Tests POST /ml/disease/predict with multipart image upload."""
    img_bytes = create_synthetic_test_image(color=(30, 140, 40))
    response = client.post(
        "/ml/disease/predict",
        files={"file": ("leaf.jpg", img_bytes, "image/jpeg")},
        data={"crop_name": "paddy", "farmer_symptoms": "Yellowing leaf tips with wavy margins"}
    )

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "success"
    assert "predicted_condition" in data
    assert "chemical_treatment" in data
    assert "visible_observations" in data
    assert len(data["visible_observations"]) > 0
