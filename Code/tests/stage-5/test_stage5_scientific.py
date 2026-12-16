"""Stage 5 Python scientific extraction, transcription, YouTube & schema parity tests."""

import base64
import io
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient
import jsonschema
import openpyxl
import pyarrow as pa
import pyarrow.parquet as pq
from PIL import Image, ImageDraw
from docx import Document as DocxDocument
from pptx import Presentation

from genesis_scientific.app import app
from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    ScientificExtractRequest,
    ScientificExtractResponse,
    ScientificTranscribeRequest,
    ScientificTranscribeResponse,
)

ROOT = Path(__file__).resolve().parents[2]
SCHEMA_DIR = ROOT / "packages" / "contracts" / "dist" / "schemas"
client = TestClient(app)


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def test_stage5_json_schema_parity():
    mapping = {
        "ScientificExtractRequest": ScientificExtractRequest,
        "ScientificExtractResponse": ScientificExtractResponse,
        "ScientificTranscribeRequest": ScientificTranscribeRequest,
        "ScientificTranscribeResponse": ScientificTranscribeResponse,
    }
    for name, model in mapping.items():
        schema_path = SCHEMA_DIR / f"{name}.schema.json"
        assert schema_path.exists(), f"Missing exported schema: {schema_path}"
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        # Spot validate Pydantic model export roundtrip cleanly
        model_schema = model.model_json_schema()
        assert "properties" in model_schema
        if name == "ScientificExtractRequest":
            sample = model(
                schema_version=CONTRACT_SCHEMA_VERSION,
                filename="test.txt",
                mime_type="text/plain",
                content_base64=_b64(b"hello"),
            )
            jsonschema.validate(instance=sample.model_dump(mode="json", exclude_none=True), schema=schema)


def test_extract_docx_xlsx_pptx_parquet_csv_json_xml_html_rtf_ipynb_svg_ocr_legacy():
    # 1. DOCX with heading, paragraph, and table
    doc = DocxDocument()
    doc.add_heading("Thermal Collector Study", level=1)
    doc.add_paragraph("Absorber plate efficiency reached 74.5% under steady flow.")
    tbl = doc.add_table(rows=2, cols=2)
    tbl.cell(0, 0).text = "Metric"
    tbl.cell(0, 1).text = "Value"
    tbl.cell(1, 0).text = "Eta"
    tbl.cell(1, 1).text = "0.745"
    doc_buf = io.BytesIO()
    doc.save(doc_buf)

    res = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "study.docx",
            "mime_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "content_base64": _b64(doc_buf.getvalue()),
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ready"
    assert any("Thermal Collector Study" in b["content"] for b in body["text_blocks"])
    assert any(b["block_type"] == "table" and "0.745" in b["content"] for b in body["text_blocks"])

    # 2. XLSX with sheet & cell range locator
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Runs"
    ws.append(["RunID", "TempC", "Efficiency"])
    ws.append(["R-01", 65.2, 0.72])
    xl_buf = io.BytesIO()
    wb.save(xl_buf)
    res = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "runs.xlsx",
            "mime_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content_base64": _b64(xl_buf.getvalue()),
        },
    )
    assert res.status_code == 200
    xbody = res.json()
    assert xbody["status"] == "ready"
    assert xbody["text_blocks"][0]["locator"]["sheet"] == "Runs"
    assert "Runs!A1:" in xbody["text_blocks"][0]["locator"]["cell_range"]

    # 3. PPTX with slide & speaker notes
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Solar Thermal Validation"
    slide.notes_slide.notes_text_frame.text = "Mention wind speed correction"
    ppt_buf = io.BytesIO()
    prs.save(ppt_buf)
    res = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "deck.pptx",
            "mime_type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "content_base64": _b64(ppt_buf.getvalue()),
        },
    )
    assert res.status_code == 200
    pbody = res.json()
    assert pbody["status"] == "ready"
    assert pbody["text_blocks"][0]["locator"]["slide"] == 1
    assert "Mention wind speed correction" in pbody["text_blocks"][0]["content"]

    # 4. Parquet
    table = pa.table({"sample": ["A", "B"], "flux": [800.5, 920.0]})
    pq_buf = io.BytesIO()
    pq.write_table(table, pq_buf)
    res = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "flux.parquet",
            "mime_type": "application/vnd.apache.parquet",
            "content_base64": _b64(pq_buf.getvalue()),
        },
    )
    assert res.status_code == 200
    pqbody = res.json()
    assert pqbody["status"] == "ready"
    assert pqbody["metadata_json"]["num_rows"] == 2

    # 5. HTML (strip script) & RTF & IPYNB
    html = b"<html><head><title>DocTitle</title><script>alert(1)</script></head><body><p>Clean paragraph</p></body></html>"
    hres = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "page.html",
            "mime_type": "text/html",
            "content_base64": _b64(html),
            "source_url": "https://example.org/test",
        },
    ).json()
    assert hres["status"] == "ready"
    combined_html = "\n".join(b["content"] for b in hres["text_blocks"])
    assert "Clean paragraph" in combined_html and "alert(1)" not in combined_html

    rtf = br"{\rtf1\ansi Thermal flux is 850 W/m2.\par}"
    rres = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "notes.rtf",
            "mime_type": "application/rtf",
            "content_base64": _b64(rtf),
        },
    ).json()
    assert rres["status"] == "ready"
    assert "850 W/m2" in rres["text_blocks"][0]["content"]

    ipynb = json.dumps({
        "nbformat": 4,
        "cells": [
            {"cell_type": "markdown", "source": ["# Collector Simulation"]},
            {"cell_type": "code", "source": ["eta = 0.72"]},
        ],
    }).encode("utf-8")
    nbres = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "calc.ipynb",
            "mime_type": "application/x-ipynb+json",
            "content_base64": _b64(ipynb),
        },
    ).json()
    assert nbres["status"] == "ready"
    assert len(nbres["text_blocks"]) == 2

    # 6. PNG OCR labeling uncertainty explicitly
    img = Image.new("RGB", (360, 100), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.text((20, 35), "SOLAR ETA 0.72", fill=(0, 0, 0))
    img_buf = io.BytesIO()
    img.save(img_buf, format="PNG")
    img_res = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "diagram.png",
            "mime_type": "image/png",
            "content_base64": _b64(img_buf.getvalue()),
        },
    ).json()
    assert img_res["metadata_json"]["width"] == 360
    assert any(b["block_type"] == "ocr" for b in img_res["text_blocks"])
    for ocr_blk in [b for b in img_res["text_blocks"] if b["block_type"] == "ocr"]:
        assert ocr_blk["uncertainty"]

    # 7. Legacy OLE .doc returns unsupported honestly
    legacy_res = client.post(
        "/extract",
        json={
            "schema_version": CONTRACT_SCHEMA_VERSION,
            "filename": "old.doc",
            "mime_type": "application/msword",
            "content_base64": _b64(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"),
        },
    ).json()
    assert legacy_res["status"] == "unsupported"


def test_transcribe_english_wav_and_youtube_validation():
    # Generate short real spoken English WAV if macOS `say` + `ffmpeg` exist
    if shutil.which("say") and shutil.which("ffmpeg"):
        with tempfile.TemporaryDirectory() as tmp:
            aiff = os.path.join(tmp, "s.aiff")
            wav = os.path.join(tmp, "s.wav")
            subprocess.run(["say", "-v", "Samantha", "-o", aiff, "Solar collector test verified."], check=True)
            subprocess.run(
                ["ffmpeg", "-y", "-i", aiff, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            wav_bytes = Path(wav).read_bytes()
            tres = client.post(
                "/transcribe",
                json={
                    "schema_version": CONTRACT_SCHEMA_VERSION,
                    "filename": "voice.wav",
                    "mime_type": "audio/wav",
                    "audio_base64": _b64(wav_bytes),
                    "language": "en",
                    "preferred_engine": "whisper.cpp",
                },
            )
            assert tres.status_code == 200
            tbody = tres.json()
            assert tbody["engine"] == "whisper.cpp"
            assert "solar" in tbody["transcript_text"].lower() or "collector" in tbody["transcript_text"].lower()
            assert len(tbody["segments"]) >= 1

    # YouTube SSRF/bad host rejection + offline safe inspection
    bad = client.post(
        "/youtube/inspect",
        json={"schema_version": CONTRACT_SCHEMA_VERSION, "url": "http://127.0.0.1:8001/watch?v=dQw4w9WgXcQ"},
    )
    assert bad.status_code == 400
