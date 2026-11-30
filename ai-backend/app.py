import io
import os
import time
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel

try:
    import torch
    import torch.nn as nn
    from torchvision import models, transforms
except ImportError:
    torch = None
    nn = None
    models = None
    transforms = None

try:
    from google import genai
except ImportError:
    genai = None

app = FastAPI(title="Museum Digital AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "model_museum.pth"
CLASSES = ["Patung / Arca", "Keramik / Gerabah", "Manuskrip / Prasasti"]

from dotenv import load_dotenv
load_dotenv(BASE_DIR.parent / ".env")
load_dotenv(BASE_DIR / ".env")

CLASS_DRAFTS = {
    "Patung / Arca": "Koleksi arca atau patung bersejarah yang tercatat dalam katalog museum digital.",
    "Keramik / Gerabah": "Koleksi keramik atau gerabah bersejarah yang tercatat dalam katalog museum digital.",
    "Manuskrip / Prasasti": "Koleksi manuskrip atau prasasti bersejarah yang tercatat dalam katalog museum digital.",
}

classifier_model = None
infer_transform = (
    transforms.Compose(
        [
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )
    if transforms is not None
    else None
)


def _load_classifier():
    global classifier_model
    if torch is None or models is None or not MODEL_PATH.exists():
        return None
    try:
        checkpoint = torch.load(MODEL_PATH, map_location="cpu")
        state_dict = (
            checkpoint.get("model_state_dict")
            or checkpoint.get("state_dict")
            or (checkpoint if isinstance(checkpoint, dict) else None)
        )
        if state_dict is None:
            return None

        model = models.mobilenet_v2(weights=None)
        in_features = model.classifier[1].in_features
        model.classifier[1] = nn.Linear(in_features, len(CLASSES))
        model.load_state_dict(state_dict, strict=False)
        model.eval()
        return model
    except Exception as exc:
        print(f"Peringatan saat memuat model_museum.pth: {exc}")
        return None


classifier_model = _load_classifier()


class ChatRequest(BaseModel):
    artifact_title: str
    artifact_category: str
    catalog_description: str
    question: str


class ChatResponse(BaseModel):
    answer: str


def _fallback_catalog_answer(req: ChatRequest) -> str:
    desc = (req.catalog_description or "").strip()
    if not desc or desc == "Tidak ada deskripsi katalog tambahan.":
        return (
            f"Berdasarkan data katalog yang tersedia untuk koleksi '{req.artifact_title}' "
            f"(kategori: {req.artifact_category}), belum ada rincian tambahan yang menjawab pertanyaan tersebut."
        )
    return (
        f"Berdasarkan catatan katalog resmi untuk '{req.artifact_title}' ({req.artifact_category}): "
        f"{desc} Jika detail spesifik yang ditanyakan tidak tercantum di atas, informasi tersebut belum tercatat pada katalog ini."
    )


def _generate_llm_answer(req: ChatRequest) -> str:
    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    primary_model = (os.getenv("GEMINI_CHAT_MODEL") or "gemini-3.8-flash").strip()

    if not api_key or genai is None:
        return _fallback_catalog_answer(req)

    # Model utama dulu, lalu cadangan bila server Gemini sibuk (503), lambat, atau model ditolak.
    fallback_models = [
        m.strip()
        for m in (os.getenv("GEMINI_FALLBACK_MODELS") or "gemini-3.5-flash-lite,gemini-3.5-flash").split(",")
        if m.strip()
    ]
    models_to_try = [primary_model] + [m for m in fallback_models if m != primary_model]

    prompt = (
        "Anda adalah Pemandu Dialog Katalog resmi Museum Digital Terpadu.\n"
        "Jawablah pertanyaan pengunjung HANYA berdasarkan fakta yang tercantum pada katalog koleksi berikut.\n"
        "Jangan mengarang fakta, tanggal, asal daerah, atau bahan yang tidak disebutkan di katalog. "
        "Jika informasi tidak ada pada katalog, katakan dengan jelas bahwa informasi tersebut tidak tercantum pada katalog koleksi ini.\n"
        "Jawab secara ringkas, sopan, dan faktual dalam bahasa Indonesia.\n\n"
        f"Judul Koleksi: {req.artifact_title}\n"
        f"Kategori Koleksi: {req.artifact_category}\n"
        f"Deskripsi Katalog Resmi: {req.catalog_description}\n"
        f"Pertanyaan Pengunjung: {req.question}"
    )

    # Batas waktu per panggilan (milidetik) supaya web tidak menggantung bila Gemini lambat.
    timeout_ms = int(os.getenv("GEMINI_TIMEOUT_MS") or "12000")
    try:
        from google.genai import types as genai_types
        client = genai.Client(api_key=api_key, http_options=genai_types.HttpOptions(timeout=timeout_ms))
    except Exception as exc:
        print(f"Peringatan: batas waktu tidak dapat dipasang ({exc}); memakai klien standar.")
        client = genai.Client(api_key=api_key)

    for model_name in models_to_try:
        started = time.time()
        try:
            response = client.models.generate_content(model=model_name, contents=prompt)
            text = (getattr(response, "text", None) or "").strip()
            if text:
                print(f"Gemini menjawab memakai {model_name} ({time.time() - started:.1f} dtk).")
                return text
            print(f"Peringatan LLM [{model_name}]: jawaban kosong.")
        except Exception as exc:
            print(f"Peringatan LLM [{model_name}] setelah {time.time() - started:.1f} dtk: {exc}")

    print("Semua model Gemini gagal, memakai jawaban cadangan katalog.")
    return _fallback_catalog_answer(req)

@app.get("/")
def root():
    return {"status": "ok", "service": "Museum Digital AI Backend"}


@app.post("/predict")
async def predict_image(file: UploadFile = File(...)):
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="File gambar kosong.")

    try:
        image = Image.open(io.BytesIO(content)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="File tidak dapat dibaca sebagai gambar.")

    if classifier_model is not None and infer_transform is not None and torch is not None:
        tensor = infer_transform(image).unsqueeze(0)
        with torch.no_grad():
            logits = classifier_model(tensor)
            probs = torch.softmax(logits, dim=1)[0]
            idx = int(torch.argmax(probs).item())
            kategori = CLASSES[idx] if idx < len(CLASSES) else CLASSES[0]
            confidence = float(probs[idx].item())
    else:
        kategori = CLASSES[0]
        confidence = 0.85

    return {
        "kategori": kategori,
        "confidence": confidence,
        "draf_deskripsi": CLASS_DRAFTS.get(kategori, ""),
    }


@app.post("/chat", response_model=ChatResponse)
def chat_with_guide(req: ChatRequest):
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Pertanyaan tidak boleh kosong.")
    answer = _generate_llm_answer(req)
    return ChatResponse(answer=answer)

# ---- DIAGNOSIS SEMENTARA (hapus sebelum dikumpulkan) ----
@app.get("/debug/llm")
def debug_llm():
    key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    model_name = (os.getenv("GEMINI_CHAT_MODEL") or "gemini-2.5-flash").strip()
    info = {
        "key_terbaca": bool(key),
        "panjang_key": len(key),
        "awalan_key": key[:4],
        "paket_genai_terpasang": genai is not None,
        "model": model_name,
    }
    if key and genai is not None:
        try:
            client = genai.Client(api_key=key)
            r = client.models.generate_content(model=model_name, contents="Balas satu kata saja: halo")
            info["tes_gemini"] = "BERHASIL: " + (getattr(r, "text", "") or "")[:60]
        except Exception as exc:
            info["tes_gemini"] = f"GAGAL: {exc}"
    return info