import os
import tempfile
from pathlib import Path

import gradio_client
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

HF_SPACE = os.getenv(
    "HF_SPACE",
    "vedaant2005/signbridge-ml"
)

client = gradio_client.Client(HF_SPACE)

app = FastAPI(title="SignBridge AI ML Gateway")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://signbridge-ai-1j1.pages.dev",
        "http://localhost:3000"
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TranslationRequest(BaseModel):
    text: str
    source_language: str


@app.get("/")
def home():
    return {
        "message": "SignBridge AI ML Gateway is running",
        "status": "ok"
    }


@app.get("/health")
def health():
    return {
        "status": "ok",
        "space": HF_SPACE
    }


@app.post("/speech-to-text")
async def speech_to_text(
    audio: UploadFile = File(...),
    language: str = Form("auto")
):
    suffix = Path(audio.filename or "audio.wav").suffix or ".wav"
    temp_path = None

    try:
        content = await audio.read()

        with tempfile.NamedTemporaryFile(
            delete=False, suffix=suffix
        ) as temp:
            temp.write(content)
            temp_path = temp.name

        result = client.predict(
            temp_path,
            language,
            api_name="/speech_to_text"
        )
        return result

    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)


@app.post("/translate-to-english")
def translate_to_english(request: TranslationRequest):
    try:
        return client.predict(
            request.text,
            request.source_language,
            api_name="/translate_to_english"
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.post("/text-to-speech")
def text_to_speech(text: str = Form(...)):
    try:
        result = client.predict(
            text,
            api_name="/text_to_speech"
        )

        audio_path = result
        if isinstance(result, dict):
            audio_path = result.get("path") or result.get("name")

        if not audio_path or not os.path.isfile(audio_path):
            raise RuntimeError("The Hugging Face Space did not return an audio file.")

        return FileResponse(
            audio_path,
            media_type="audio/mpeg",
            filename="speech.mp3"
        )

    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

