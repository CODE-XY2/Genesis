"""Stage 5 deterministic multi-format document, dataset, and image extractors."""

from __future__ import annotations

import base64
import csv
import io
import json
import re
from typing import Any

from bs4 import BeautifulSoup
from defusedxml import ElementTree as SafeET
import openpyxl
from PIL import Image
import pyarrow.parquet as pq
from pypdf import PdfReader
import pytesseract
from docx import Document as DocxDocument
from pptx import Presentation
from striprtf.striprtf import rtf_to_text

from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    ExtractedTextBlock,
    IngestLocator,
    ScientificExtractRequest,
    ScientificExtractResponse,
)

PARSER_VERSION = "stage5-extractors/1.0.0"

MAX_TEXT_BLOCK_CHARS = 3500


def _col_letter(idx: int) -> str:
    """Convert 1-based column index to Excel column letters."""
    out = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        out = chr(65 + rem) + out
    return out or "A"


def extract_artifact(req: ScientificExtractRequest) -> ScientificExtractResponse:
    """Dispatch deterministic format extraction preserving source locators & honest errors."""
    try:
        raw = base64.b64decode(req.content_base64, validate=True)
    except Exception as exc:
        return ScientificExtractResponse(
            schema_version=CONTRACT_SCHEMA_VERSION,
            status="failed",
            parser_name="base64-decoder",
            parser_version=PARSER_VERSION,
            text_blocks=[],
            metadata_json={"filename": req.filename, "mime_type": req.mime_type},
            warnings=[],
            error_message=f"Invalid base64 payload: {exc}",
        )

    mime = req.mime_type.split(";")[0].strip().lower()
    ext = ("." + req.filename.rsplit(".", 1)[-1].lower()) if "." in req.filename else ""
    warnings: list[str] = []

    try:
        if mime == "application/pdf":
            return _extract_pdf(raw)

        if mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
            return _extract_docx(raw)

        if mime == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
            return _extract_xlsx(raw)

        if mime == "application/vnd.openxmlformats-officedocument.presentationml.presentation":
            return _extract_pptx(raw)

        if mime in (
            "application/msword",
            "application/vnd.ms-excel",
            "application/vnd.ms-powerpoint",
            "application/zip",
            "application/octet-stream",
        ):
            return ScientificExtractResponse(
                schema_version=CONTRACT_SCHEMA_VERSION,
                status="unsupported",
                parser_name="legacy-ole-guard",
                parser_version=PARSER_VERSION,
                text_blocks=[],
                metadata_json={"filename": req.filename, "mime_type": mime, "size_bytes": len(raw)},
                warnings=[
                    "Format stored immutably without automated extraction; convert legacy binary or archive manually."
                ],
                error_message=None,
            )

        if mime == "application/vnd.apache.parquet" or ext == ".parquet":
            return _extract_parquet(raw)

        if mime == "text/csv" or ext in (".csv", ".tsv"):
            return _extract_csv(raw, delimiter="\t" if ext == ".tsv" else ",")

        if mime == "application/x-ipynb+json" or ext == ".ipynb":
            return _extract_ipynb(raw)

        if mime == "application/json" or ext == ".json":
            return _extract_json(raw)

        if mime in ("application/xml", "text/xml") or ext == ".xml":
            return _extract_xml(raw)

        if mime == "image/svg+xml" or ext == ".svg":
            return _extract_svg(raw)

        if mime == "text/html" or ext in (".html", ".htm"):
            return _extract_html(raw, source_url=req.source_url)

        if mime == "application/rtf" or ext == ".rtf":
            return _extract_rtf(raw)

        if mime in ("image/png", "image/jpeg", "image/webp"):
            return _extract_image_ocr(raw, mime)

        if mime in ("audio/wav", "audio/mpeg", "audio/mp4") or ext in (".wav", ".mp3", ".m4a"):
            return ScientificExtractResponse(
                schema_version=CONTRACT_SCHEMA_VERSION,
                status="partially_processed",
                parser_name="audio-metadata-placeholder",
                parser_version=PARSER_VERSION,
                text_blocks=[
                    ExtractedTextBlock(
                        block_type="metadata",
                        content=f"Audio resource stored ({mime}, {len(raw)} bytes). Use transcription workflow to produce editable transcript.",
                        locator=IngestLocator(label="Audio track (00:00)", start_sec=0.0),
                    )
                ],
                metadata_json={"mime_type": mime, "size_bytes": len(raw), "requires_transcription": True},
                warnings=["Audio uploaded; run scheduled transcription step to index spoken words."],
                error_message=None,
            )

        # Fallback: printable text / markdown / source code
        return _extract_text_or_code(raw, req.filename, mime)

    except Exception as exc:
        return ScientificExtractResponse(
            schema_version=CONTRACT_SCHEMA_VERSION,
            status="failed",
            parser_name=f"extractor:{mime}",
            parser_version=PARSER_VERSION,
            text_blocks=[],
            metadata_json={"filename": req.filename, "mime_type": mime},
            warnings=warnings,
            error_message=str(exc)[:1000],
        )


def _extract_pdf(raw: bytes) -> ScientificExtractResponse:
    reader = PdfReader(io.BytesIO(raw))
    blocks: list[ExtractedTextBlock] = []
    warnings: list[str] = []
    empty_image_pages = 0
    total_images = 0

    for idx, page in enumerate(reader.pages, start=1):
        txt = (page.extract_text() or "").strip()
        try:
            page_images = len(page.images)
        except Exception:
            page_images = 0
        total_images += page_images

        if txt:
            figure_refs = re.findall(r"(?:Figure|Fig\.|Table)\s+\d+", txt, flags=re.IGNORECASE)
            prefix = f"[Refs: {', '.join(dict.fromkeys(figure_refs[:6]))}] " if figure_refs else ""
            blocks.append(
                ExtractedTextBlock(
                    block_type="text",
                    content=f"{prefix}{txt}"[:MAX_TEXT_BLOCK_CHARS * 4],
                    locator=IngestLocator(page=idx, label=f"Page {idx}"),
                )
            )
        elif page_images > 0:
            empty_image_pages += 1
            warnings.append(f"Page {idx} contains {page_images} image(s) without selectable text.")
            blocks.append(
                ExtractedTextBlock(
                    block_type="metadata",
                    content=f"Page {idx} contains {page_images} embedded image(s) with no embedded text stream.",
                    locator=IngestLocator(page=idx, label=f"Page {idx}"),
                    uncertainty="No selectable text extracted from image-only page; OCR or visual review required.",
                )
            )

    status: Any = "ready"
    if len(reader.pages) == 0:
        status = "failed"
    elif empty_image_pages == len(reader.pages) and empty_image_pages > 0:
        status = "partially_processed"

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status=status,
        parser_name="pypdf",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={
            "page_count": len(reader.pages),
            "embedded_image_count": total_images,
            "empty_image_pages": empty_image_pages,
        },
        warnings=warnings,
    )


def _extract_docx(raw: bytes) -> ScientificExtractResponse:
    doc = DocxDocument(io.BytesIO(raw))
    blocks: list[ExtractedTextBlock] = []
    para_idx = 0
    current_section = "Document Body"

    for p in doc.paragraphs:
        txt = p.text.strip()
        if not txt:
            continue
        para_idx += 1
        style_name = p.style.name if p.style else ""
        is_heading = style_name.lower().startswith("heading")
        if is_heading:
            current_section = txt[:80]
        blocks.append(
            ExtractedTextBlock(
                block_type="heading" if is_heading else "text",
                content=txt,
                locator=IngestLocator(
                    section=current_section,
                    line_start=para_idx,
                    label=f"Section '{current_section}' (para {para_idx})",
                ),
            )
        )

    for t_idx, tbl in enumerate(doc.tables, start=1):
        row_lines: list[str] = []
        for r_idx, row in enumerate(tbl.rows[:200], start=1):
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            row_lines.append(f"Row {r_idx}: " + " | ".join(cells))
        if row_lines:
            blocks.append(
                ExtractedTextBlock(
                    block_type="table",
                    content="\n".join(row_lines),
                    locator=IngestLocator(
                        section=f"Table {t_idx}",
                        label=f"Table {t_idx} ({len(tbl.rows)} rows)",
                    ),
                )
            )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if blocks else "partially_processed",
        parser_name="python-docx",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"paragraph_count": para_idx, "table_count": len(doc.tables)},
        warnings=[] if blocks else ["DOCX contained no extractable paragraphs or tables."],
    )


def _extract_xlsx(raw: bytes) -> ScientificExtractResponse:
    wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    blocks: list[ExtractedTextBlock] = []
    sheet_stats: list[dict[str, Any]] = []

    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            rows = list(ws.iter_rows(values_only=True))
            non_empty_rows = [(i + 1, r) for i, r in enumerate(rows) if any(v is not None for v in r)]
            sheet_stats.append({"sheet": sheet_name, "rows": len(non_empty_rows)})

            if not non_empty_rows:
                continue

            header_row_num, header_vals = non_empty_rows[0]
            headers = [str(v) if v is not None else f"Col{_col_letter(i + 1)}" for i, v in enumerate(header_vals)]
            last_col = _col_letter(max(1, len(headers)))

            # Chunk 25 rows at a time preserving exact sheet & cell range locators
            for batch_start in range(0, len(non_empty_rows), 25):
                batch = non_empty_rows[batch_start : batch_start + 25]
                r_start = batch[0][0]
                r_end = batch[-1][0]
                cell_range = f"{sheet_name}!A{r_start}:{last_col}{r_end}"
                lines = [f"Headers ({sheet_name} row {header_row_num}): " + " | ".join(headers)]
                for r_num, r_vals in batch:
                    formatted_cells = [
                        f"{_col_letter(c_i + 1)}{r_num}={'' if val is None else val}"
                        for c_i, val in enumerate(r_vals[:20])
                    ]
                    lines.append(f"Row {r_num}: " + ", ".join(formatted_cells))

                blocks.append(
                    ExtractedTextBlock(
                        block_type="table",
                        content="\n".join(lines),
                        locator=IngestLocator(
                            sheet=sheet_name,
                            row=r_start,
                            col=f"A:{last_col}",
                            cell_range=cell_range,
                            label=cell_range,
                        ),
                    )
                )
    finally:
        wb.close()

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if blocks else "partially_processed",
        parser_name="openpyxl",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"sheets": sheet_stats},
        warnings=[] if blocks else ["Workbook contained no non-empty cells."],
    )


def _extract_pptx(raw: bytes) -> ScientificExtractResponse:
    prs = Presentation(io.BytesIO(raw))
    blocks: list[ExtractedTextBlock] = []

    for s_idx, slide in enumerate(prs.slides, start=1):
        parts: list[str] = []
        for shape in slide.shapes:
            if shape.has_text_frame:
                txt = "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())
                if txt:
                    parts.append(txt)
            elif shape.has_table:
                for row in shape.table.rows:
                    parts.append(" | ".join(c.text.strip() for c in row.cells))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append(f"[Speaker Notes] {notes}")

        content = "\n".join(parts).strip()
        if content:
            blocks.append(
                ExtractedTextBlock(
                    block_type="slide",
                    content=content,
                    locator=IngestLocator(slide=s_idx, label=f"Slide {s_idx}"),
                )
            )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if blocks else "partially_processed",
        parser_name="python-pptx",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"slide_count": len(prs.slides)},
        warnings=[] if blocks else ["Presentation contained no extractable slide text."],
    )


def _extract_csv(raw: bytes, delimiter: str = ",") -> ScientificExtractResponse:
    text = raw.decode("utf-8", errors="replace")
    reader = list(csv.reader(io.StringIO(text), delimiter=delimiter))
    if not reader:
        return ScientificExtractResponse(
            schema_version=CONTRACT_SCHEMA_VERSION,
            status="partially_processed",
            parser_name="csv-reader",
            parser_version=PARSER_VERSION,
            text_blocks=[],
            metadata_json={"row_count": 0},
            warnings=["CSV was empty."],
        )

    headers = reader[0]
    blocks = [
        ExtractedTextBlock(
            block_type="schema",
            content=f"CSV schema ({len(headers)} columns, {max(0, len(reader) - 1)} data rows): " + ", ".join(headers),
            locator=IngestLocator(row=1, label="Row 1 (Schema Header)"),
        )
    ]

    for start in range(1, len(reader), 40):
        batch = reader[start : start + 40]
        r_start = start + 1
        r_end = start + len(batch)
        lines = [f"Row {start + i + 1}: " + " | ".join(row) for i, row in enumerate(batch)]
        blocks.append(
            ExtractedTextBlock(
                block_type="table",
                content="\n".join(lines),
                locator=IngestLocator(
                    line_start=r_start,
                    line_end=r_end,
                    label=f"Rows {r_start}-{r_end}",
                ),
            )
        )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready",
        parser_name="csv-reader",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"headers": headers, "row_count": max(0, len(reader) - 1)},
        warnings=[],
    )


def _extract_parquet(raw: bytes) -> ScientificExtractResponse:
    table = pq.read_table(io.BytesIO(raw))
    schema_lines = [f"{field.name}: {field.type}" for field in table.schema]
    blocks = [
        ExtractedTextBlock(
            block_type="schema",
            content=f"Parquet schema ({table.num_rows} rows, {table.num_columns} columns):\n"
            + "\n".join(schema_lines),
            locator=IngestLocator(section="schema", label="Parquet Schema"),
        )
    ]

    sample = table.slice(0, min(50, table.num_rows)).to_pylist()
    if sample:
        blocks.append(
            ExtractedTextBlock(
                block_type="table",
                content=json.dumps(sample, default=str, indent=2)[:MAX_TEXT_BLOCK_CHARS * 2],
                locator=IngestLocator(line_start=1, line_end=len(sample), label=f"Rows 1-{len(sample)}"),
            )
        )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready",
        parser_name="pyarrow.parquet",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"num_rows": table.num_rows, "num_columns": table.num_columns, "columns": schema_lines},
        warnings=[],
    )


def _extract_json(raw: bytes) -> ScientificExtractResponse:
    text = raw.decode("utf-8", errors="replace")
    parsed = json.loads(text)
    if isinstance(parsed, dict):
        summary = f"JSON Object keys ({len(parsed)}): {', '.join(list(parsed.keys())[:40])}"
    elif isinstance(parsed, list):
        summary = f"JSON Array length {len(parsed)}"
    else:
        summary = f"JSON scalar ({type(parsed).__name__})"

    pretty = json.dumps(parsed, indent=2)
    blocks = [
        ExtractedTextBlock(
            block_type="schema",
            content=summary,
            locator=IngestLocator(section="root", label="JSON Root Schema"),
        )
    ]
    for offset in range(0, len(pretty), MAX_TEXT_BLOCK_CHARS):
        chunk = pretty[offset : offset + MAX_TEXT_BLOCK_CHARS]
        blocks.append(
            ExtractedTextBlock(
                block_type="code",
                content=chunk,
                locator=IngestLocator(section=f"offset:{offset}", label=f"JSON bytes {offset}-{offset + len(chunk)}"),
            )
        )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready",
        parser_name="json",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"schema_summary": summary},
        warnings=[],
    )


def _extract_ipynb(raw: bytes) -> ScientificExtractResponse:
    nb = json.loads(raw.decode("utf-8", errors="replace"))
    cells = nb.get("cells", [])
    blocks: list[ExtractedTextBlock] = []

    for idx, cell in enumerate(cells, start=1):
        ctype = cell.get("cell_type", "unknown")
        src = "".join(cell.get("source", [])) if isinstance(cell.get("source"), list) else str(cell.get("source", ""))
        src = src.strip()
        if src:
            blocks.append(
                ExtractedTextBlock(
                    block_type="notebook_cell",
                    content=f"[{ctype}] {src}",
                    locator=IngestLocator(section=f"Cell {idx}", label=f"Notebook Cell {idx} ({ctype})"),
                )
            )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if blocks else "partially_processed",
        parser_name="ipynb-json",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"nbformat": nb.get("nbformat"), "cell_count": len(cells)},
        warnings=[],
    )


def _extract_xml(raw: bytes) -> ScientificExtractResponse:
    root = SafeET.fromstring(raw.decode("utf-8", errors="replace"))
    child_tags = list(dict.fromkeys(el.tag for el in root.iter()))[:60]
    text_items = [t.strip() for t in root.itertext() if t and t.strip()]
    blocks = [
        ExtractedTextBlock(
            block_type="schema",
            content=f"XML root <{root.tag}> elements: {', '.join(child_tags)}",
            locator=IngestLocator(section=root.tag, label=f"XML Schema <{root.tag}>"),
        )
    ]
    if text_items:
        blocks.append(
            ExtractedTextBlock(
                block_type="text",
                content="\n".join(text_items)[:MAX_TEXT_BLOCK_CHARS * 4],
                locator=IngestLocator(section=root.tag, label=f"XML Content <{root.tag}>"),
            )
        )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready",
        parser_name="defusedxml",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"root_tag": root.tag, "unique_tags": len(child_tags)},
        warnings=[],
    )


def _extract_svg(raw: bytes) -> ScientificExtractResponse:
    root = SafeET.fromstring(raw.decode("utf-8", errors="replace"))
    texts = [t.strip() for t in root.itertext() if t and t.strip()]
    content = "\n".join(texts) if texts else f"Sanitized vector graphic (<{root.tag}>) with no embedded text elements."
    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready",
        parser_name="defusedxml-svg",
        parser_version=PARSER_VERSION,
        text_blocks=[
            ExtractedTextBlock(
                block_type="ocr" if not texts else "text",
                content=content,
                locator=IngestLocator(section="svg", label="SVG Document"),
            )
        ],
        metadata_json={"width": root.attrib.get("width"), "height": root.attrib.get("height"), "text_nodes": len(texts)},
        warnings=[] if texts else ["SVG contained vector geometry without text nodes."],
    )


def _extract_html(raw: bytes, source_url: str | None = None) -> ScientificExtractResponse:
    soup = BeautifulSoup(raw.decode("utf-8", errors="replace"), "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    title = soup.title.string.strip() if soup.title and soup.title.string else None
    text = soup.get_text("\n", strip=True)
    blocks: list[ExtractedTextBlock] = []
    if title:
        blocks.append(
            ExtractedTextBlock(
                block_type="heading",
                content=title,
                locator=IngestLocator(section="title", url=source_url, label="HTML Title"),
            )
        )
    if text:
        for off in range(0, len(text), MAX_TEXT_BLOCK_CHARS):
            blocks.append(
                ExtractedTextBlock(
                    block_type="text",
                    content=text[off : off + MAX_TEXT_BLOCK_CHARS],
                    locator=IngestLocator(
                        section=f"body:{off}",
                        url=source_url,
                        label=f"HTML Body ({off}-{off + len(text[off : off + MAX_TEXT_BLOCK_CHARS])})",
                    ),
                )
            )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if blocks else "partially_processed",
        parser_name="beautifulsoup4",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"title": title, "source_url": source_url},
        warnings=[] if blocks else ["HTML document contained no visible text after removing scripts/styles."],
    )


def _extract_rtf(raw: bytes) -> ScientificExtractResponse:
    txt = rtf_to_text(raw.decode("utf-8", errors="replace")).strip()
    blocks = (
        [
            ExtractedTextBlock(
                block_type="text",
                content=txt[:MAX_TEXT_BLOCK_CHARS * 4],
                locator=IngestLocator(section="body", label="RTF Body"),
            )
        ]
        if txt
        else []
    )
    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if blocks else "partially_processed",
        parser_name="striprtf",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"char_count": len(txt)},
        warnings=[],
    )


def _extract_image_ocr(raw: bytes, mime: str) -> ScientificExtractResponse:
    img = Image.open(io.BytesIO(raw))
    width, height = img.size
    fmt = img.format or mime
    ocr_text = ""
    warnings: list[str] = []

    try:
        ocr_text = pytesseract.image_to_string(img).strip()
    except Exception as exc:
        warnings.append(f"OCR unavailable/failed: {exc}")

    blocks: list[ExtractedTextBlock] = [
        ExtractedTextBlock(
            block_type="metadata",
            content=f"Image artifact ({fmt}, {width}x{height}px, mode={img.mode}).",
            locator=IngestLocator(section="image", label=f"Image ({width}x{height})"),
        )
    ]
    if ocr_text:
        blocks.append(
            ExtractedTextBlock(
                block_type="ocr",
                content=ocr_text,
                locator=IngestLocator(section="ocr", label="Image OCR Text"),
                uncertainty="Extracted via Tesseract OCR; verify equations, axes, or diagram symbols manually.",
            )
        )
    else:
        warnings.append("No text detected via OCR; visual diagram interpretation requires researcher or VLM review.")

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if ocr_text else "partially_processed",
        parser_name="pillow+tesseract",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"width": width, "height": height, "format": fmt, "ocr_chars": len(ocr_text)},
        warnings=warnings,
    )


def _extract_text_or_code(raw: bytes, filename: str, mime: str) -> ScientificExtractResponse:
    text = raw.decode("utf-8", errors="replace")
    lines = text.splitlines()
    blocks: list[ExtractedTextBlock] = []
    block_type: Any = "code" if mime == "text/x-python" or filename.endswith((".py", ".ts", ".js", ".sql")) else "text"

    if not lines:
        return ScientificExtractResponse(
            schema_version=CONTRACT_SCHEMA_VERSION,
            status="partially_processed",
            parser_name="utf8-text",
            parser_version=PARSER_VERSION,
            text_blocks=[],
            metadata_json={"line_count": 0},
            warnings=["File contained zero lines."],
        )

    for start in range(0, len(lines), 80):
        slice_lines = lines[start : start + 80]
        chunk = "\n".join(slice_lines).strip()
        if chunk:
            blocks.append(
                ExtractedTextBlock(
                    block_type=block_type,
                    content=chunk,
                    locator=IngestLocator(
                        line_start=start + 1,
                        line_end=start + len(slice_lines),
                        label=f"Lines {start + 1}-{start + len(slice_lines)}",
                    ),
                )
            )

    return ScientificExtractResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        status="ready" if blocks else "partially_processed",
        parser_name="utf8-text",
        parser_version=PARSER_VERSION,
        text_blocks=blocks,
        metadata_json={"line_count": len(lines)},
        warnings=[],
    )
