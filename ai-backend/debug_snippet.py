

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
