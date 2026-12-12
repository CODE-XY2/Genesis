"""Stage 5 YouTube URL validation, metadata collection, and transcript retrieval (no access-control bypass)."""

from __future__ import annotations

import os
import re
from urllib.parse import parse_qs, urlparse

import httpx
from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api._errors import (
    NoTranscriptFound,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
)

from genesis_scientific.contracts import (
    CONTRACT_SCHEMA_VERSION,
    ScientificYoutubeResponse,
    TranscriptSegment,
)

YOUTUBE_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")
ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}


def extract_youtube_video_id(raw_url: str) -> str:
    """Validate strictly against public YouTube hostnames and extract canonical 11-char video ID."""
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("https", "http"):
        raise ValueError("YouTube URL must use http or https scheme.")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise ValueError(f"Unsupported hostname for YouTube URL: {host}")

    video_id: str | None = None
    if "youtu.be" in host:
        part = parsed.path.strip("/").split("/")[0]
        video_id = part or None
    elif parsed.path == "/watch":
        video_id = parse_qs(parsed.query).get("v", [None])[0]
    elif parsed.path.startswith(("/shorts/", "/embed/", "/live/")):
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) >= 2:
            video_id = parts[1]

    if not video_id or not YOUTUBE_ID_PATTERN.match(video_id):
        raise ValueError("Could not parse a valid 11-character YouTube video ID.")
    return video_id


def inspect_youtube_resource(url: str) -> ScientificYoutubeResponse:
    """Fetch public YouTube oEmbed metadata and official caption transcript when publicly permitted."""
    video_id = extract_youtube_video_id(url)
    canonical_url = f"https://www.youtube.com/watch?v={video_id}"
    warnings: list[str] = []

    title = f"YouTube Video ({video_id})"
    author: str | None = None

    if os.environ.get("GENESIS_OFFLINE_TEST_MODE") != "1":
        try:
            with httpx.Client(timeout=8.0, follow_redirects=False) as client:
                r = client.get(
                    "https://www.youtube.com/oembed",
                    params={"url": canonical_url, "format": "json"},
                )
                if r.status_code == 200:
                    data = r.json()
                    if isinstance(data.get("title"), str) and data["title"].strip():
                        title = data["title"].strip()
                    if isinstance(data.get("author_name"), str):
                        author = data["author_name"].strip()
                else:
                    warnings.append(f"YouTube oEmbed returned HTTP {r.status_code}.")
        except Exception as exc:
            warnings.append(f"YouTube oEmbed metadata lookup unavailable: {exc}")

    segments: list[TranscriptSegment] = []
    transcript_status = "unavailable"
    language: str | None = None

    if os.environ.get("GENESIS_OFFLINE_TEST_MODE") != "1":
        try:
            api = YouTubeTranscriptApi()
            fetched = api.fetch(video_id, languages=["en", "en-US", "en-GB"])
            language = getattr(fetched, "language_code", "en") or "en"
            for snippet in fetched:
                start = float(getattr(snippet, "start", 0.0))
                dur = float(getattr(snippet, "duration", 0.0))
                txt = str(getattr(snippet, "text", "")).strip()
                if txt:
                    segments.append(
                        TranscriptSegment(
                            start_sec=round(start, 2),
                            end_sec=round(start + max(dur, 0.0), 2),
                            text=txt,
                        )
                    )
            transcript_status = "ready" if segments else "unavailable"
        except (TranscriptsDisabled, VideoUnavailable):
            transcript_status = "access_restricted"
            warnings.append("Transcript is disabled or video is restricted/unavailable.")
        except RequestBlocked:
            transcript_status = "access_restricted"
            warnings.append("YouTube transcript request rate-limited/blocked; no bypass attempted.")
        except NoTranscriptFound:
            transcript_status = "unavailable"
            warnings.append("No English caption transcript published for this video.")
        except Exception as exc:
            transcript_status = "unavailable"
            warnings.append(f"Transcript unavailable: {exc}")

    transcript_text = "\n".join(f"[{s.start_sec:.2f}s] {s.text}" for s in segments)

    return ScientificYoutubeResponse(
        schema_version=CONTRACT_SCHEMA_VERSION,
        video_id=video_id,
        title=title,
        author=author,
        transcript_available=len(segments) > 0,
        transcript_status=transcript_status,  # type: ignore[arg-type]
        language=language,
        segments=segments,
        transcript_text=transcript_text,
        warnings=warnings,
    )
