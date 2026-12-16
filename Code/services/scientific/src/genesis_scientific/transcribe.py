"""Stage 5 English-first local audio transcription (whisper.cpp primary on Apple M5, faster-whisper fallback)."""

from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import tempfile
import time
import wave

import numpy as np

from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    ScientificTranscribeRequest,
    ScientificTranscribeResponse,
    TranscriptSegment,
)

DEFAULT_WHISPER_CPP_MODEL = os.environ.get(
    "WHISPER_CPP_MODEL_PATH",
    os.path.abspath(
        os.path.join(
            os.path.dirname(__file__),
            "../../../../data/whisper-models/ggml-tiny.en.bin",
        )
    ),
)


def _timestamp_str_to_sec(raw: str | None) -> float:
    if not raw:
        return 0.0
    parts = raw.replace(",", ".").split(":")
    if len(parts) == 3:
        return round(int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2]), 3)
    return 0.0


def _convert_to_16k_wav(input_path: str, wav_path: str) -> float:
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        subprocess.run(
            [ffmpeg_bin, "-y", "-i", input_path, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav_path],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    elif input_path.lower().endswith(".wav"):
        shutil.copyfile(input_path, wav_path)
    else:
        raise RuntimeError("ffmpeg is required to decode non-WAV audio streams.")

    with wave.open(wav_path, "rb") as wf:
        frames = wf.getnframes()
        rate = wf.getframerate() or 16000
        return round(frames / float(rate), 3)


def transcribe_audio_bytes(req: ScientificTranscribeRequest) -> ScientificTranscribeResponse:
    """Decode WAV/MP3/M4A to 16kHz PCM and transcribe sequentially with whisper.cpp or faster-whisper."""
    raw = base64.b64decode(req.audio_base64, validate=True)
    ext = ("." + req.filename.rsplit(".", 1)[-1].lower()) if "." in req.filename else ".wav"
    lang = req.language.split("-")[0].lower() or "en"
    t0 = time.perf_counter()

    with tempfile.TemporaryDirectory() as tmp:
        raw_path = os.path.join(tmp, f"input{ext}")
        wav_path = os.path.join(tmp, "normalized_16k.wav")
        with open(raw_path, "wb") as f:
            f.write(raw)

        duration_sec = _convert_to_16k_wav(raw_path, wav_path)
        whisper_cli = shutil.which("whisper-cli")
        model_exists = os.path.exists(DEFAULT_WHISPER_CPP_MODEL)

        use_wcpp = (
            req.preferred_engine == "whisper.cpp"
            or (req.preferred_engine == "auto" and whisper_cli and model_exists)
        )

        if use_wcpp:
            if not whisper_cli or not model_exists:
                raise RuntimeError("whisper-cli binary or ggml-tiny.en.bin model not found.")
            out_prefix = os.path.join(tmp, "out")
            subprocess.run(
                [
                    whisper_cli,
                    "-m",
                    DEFAULT_WHISPER_CPP_MODEL,
                    "-f",
                    wav_path,
                    "-l",
                    lang,
                    "-oj",
                    "-of",
                    out_prefix,
                    "-np",
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            with open(out_prefix + ".json", "r", encoding="utf-8") as jf:
                data = json.load(jf)
            segments: list[TranscriptSegment] = []
            for seg in data.get("transcription", []):
                txt = str(seg.get("text", "")).strip()
                if not txt:
                    continue
                ts = seg.get("timestamps", {})
                segments.append(
                    TranscriptSegment(
                        start_sec=_timestamp_str_to_sec(ts.get("from")),
                        end_sec=_timestamp_str_to_sec(ts.get("to")),
                        text=txt,
                        confidence=None,
                    )
                )
            transcript_text = " ".join(s.text for s in segments).strip()
            return ScientificTranscribeResponse(
                schema_version=CONTRACT_SCHEMA_VERSION,
                engine="whisper.cpp",
                model_version="ggml-tiny.en.bin (whisper.cpp 1.9.6)",
                language=lang,
                transcript_text=transcript_text,
                segments=segments,
                duration_sec=duration_sec,
                confidence=None,
                elapsed_ms=round((time.perf_counter() - t0) * 1000, 1),
            )

        # Fallback: faster-whisper via wave->numpy float32 array
        from faster_whisper import WhisperModel

        with wave.open(wav_path, "rb") as wf:
            pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0

        model = WhisperModel("tiny.en", device="cpu", compute_type="int8")
        raw_segs, info = model.transcribe(pcm, language=lang, beam_size=5)
        segments = []
        probs: list[float] = []
        for s in raw_segs:
            txt = s.text.strip()
            if not txt:
                continue
            prob = round(min(1.0, max(0.0, float(np.exp(s.avg_logprob)))), 3)
            probs.append(prob)
            segments.append(
                TranscriptSegment(
                    start_sec=round(float(s.start), 3),
                    end_sec=round(float(s.end), 3),
                    text=txt,
                    confidence=prob,
                )
            )
        transcript_text = " ".join(s.text for s in segments).strip()
        avg_conf = round(sum(probs) / len(probs), 3) if probs else None
        return ScientificTranscribeResponse(
            schema_version=CONTRACT_SCHEMA_VERSION,
            engine="faster-whisper",
            model_version="tiny.en (faster-whisper 1.2.1 int8)",
            language=info.language or lang,
            transcript_text=transcript_text,
            segments=segments,
            duration_sec=duration_sec,
            confidence=avg_conf,
            elapsed_ms=round((time.perf_counter() - t0) * 1000, 1),
        )
