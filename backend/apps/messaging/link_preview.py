"""
Preview of a link sent in a message: the title, description, site name and picture of the page.

The server reads the page, never the reader's browser, and the picture comes
back as a small ``data:`` image: opening a chat must not tell the owner of a
link who read it or from which address. Pages are read through
:func:`apps.core.netguard.fetch_public_page` (public https addresses only).

Texts go through :func:`~apps.messaging.masking.mask`, so a page title cannot
carry the phone number that the message itself may not show (BR-MSG-01).
"""

import base64
import hashlib
import io
import re
import threading
import time
from html.parser import HTMLParser
from urllib.parse import urljoin

from django.core.cache import cache
from PIL import Image

from apps.core.errors import DomainError
from apps.core.netguard import fetch_public_page

from .masking import mask

PAGE_SECONDS = 5
IMAGE_SECONDS = 3
# Reading stops at the end of <head>; YouTube's comes after 850 kB.
PAGE_MAX_BYTES = 1536 * 1024
IMAGE_MAX_BYTES = 3 * 1024 * 1024
# Decoded size limit: a tiny file can unpack to gigabytes, and the server has 512 MB.
IMAGE_MAX_PIXELS = 12_000_000
IMAGE_SIZE = (192, 192)

FOUND_FOR_SECONDS = 24 * 3600
MISSING_FOR_SECONDS = 10 * 60

EMPTY = {"title": None, "description": None, "site_name": None, "image": None}
_LIMITS = {"title": 200, "description": 300, "site_name": 80}
_HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; BLADUS-LinkPreview/1)", "Accept-Language": "fr,ar;q=0.8,en;q=0.6"}

# Slow sites may hold at most 2 of the 4 threads of a worker (gunicorn.conf.py).
_slots = threading.BoundedSemaphore(2)


class _HeadParser(HTMLParser):
    """Collects the ``<title>`` and the ``<meta>`` tags of a page (first value of each name wins)."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        """Keep a named meta tag; note that a title starts."""
        if tag == "title":
            self._in_title = not self.title
        elif tag == "meta":
            values = dict(attrs)
            name = (values.get("property") or values.get("name") or "").strip().lower()
            content = (values.get("content") or "").strip()
            if name and content:
                self.meta.setdefault(name, content)

    def handle_endtag(self, tag):
        """The title ends."""
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        """Text of the title."""
        if self._in_title:
            self.title += data


def _decode(body: bytes, content_type: str) -> str:
    """Text of a page, in the charset of its header or of its meta tag, else UTF-8."""
    found = re.search(r"charset=[\"']?([\w-]+)", content_type, re.I) or re.search(
        rb"charset=[\"']?([\w-]+)", body[:2048], re.I)
    charset = found.group(1) if found else "utf-8"
    if isinstance(charset, bytes):
        charset = charset.decode("ascii", "ignore")
    try:
        return body.decode(charset, "replace")
    except (LookupError, ValueError):
        return body.decode("utf-8", "replace")


def _thumbnail(url: str) -> str | None:
    """The picture at ``url`` as a small WebP ``data:`` URL, or None when it cannot be used."""
    try:
        answer = fetch_public_page(url, deadline=time.monotonic() + IMAGE_SECONDS, max_bytes=IMAGE_MAX_BYTES,
                                   headers={**_HEADERS, "Accept": "image/webp,image/png,image/jpeg"})
        if answer.status != 200:
            return None
        with Image.open(io.BytesIO(answer.body), formats=["JPEG", "PNG", "WEBP", "GIF"]) as picture:
            if picture.width * picture.height > IMAGE_MAX_PIXELS:
                return None
            picture.draft("RGB", (IMAGE_SIZE[0] * 2, IMAGE_SIZE[1] * 2))
            # Cover a square: cut the longer side around the center.
            side = min(picture.size)
            left, top = (picture.width - side) // 2, (picture.height - side) // 2
            small = picture.convert("RGBA").resize(IMAGE_SIZE, box=(left, top, left + side, top + side))
        out = io.BytesIO()
        small.save(out, "WEBP", quality=70)
    except (DomainError, OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        return None  # a preview without a picture is still useful
    return "data:image/webp;base64," + base64.b64encode(out.getvalue()).decode("ascii")


def _read(url: str) -> dict:
    """Fetch and describe a page; :data:`EMPTY` when it cannot be read or says nothing."""
    try:
        answer = fetch_public_page(url, deadline=time.monotonic() + PAGE_SECONDS, max_bytes=PAGE_MAX_BYTES, stop_at=b"</head",
                                   headers={**_HEADERS, "Accept": "text/html,application/xhtml+xml"})
    except DomainError:
        return EMPTY
    content_type = answer.headers.get("content-type", "")
    if answer.status != 200 or "html" not in content_type.lower():
        return EMPTY
    parser = _HeadParser()
    parser.feed(_decode(answer.body, content_type))
    meta = parser.meta

    def text(field: str, *candidates: str | None) -> str | None:
        """First non-empty candidate on one line, masked and cut to the limit of ``field``."""
        value = next((clean for c in candidates if (clean := " ".join((c or "").split()))), None)
        return mask(value)[:_LIMITS[field]] if value else None

    title = text("title", meta.get("og:title"), meta.get("twitter:title"), parser.title)
    if not title:
        return EMPTY
    image = meta.get("og:image:secure_url") or meta.get("og:image") or meta.get("twitter:image")
    return {
        "title": title,
        "description": text("description", meta.get("og:description"), meta.get("twitter:description"),
                            meta.get("description")),
        "site_name": text("site_name", meta.get("og:site_name")),
        "image": _thumbnail(_https(urljoin(answer.url, image))) if image else None,
    }


def _https(url: str) -> str:
    """The https form of an http link: only https is fetched, and nearly every site has it."""
    return re.sub(r"^http://", "https://", url.strip(), flags=re.I)


def preview(url: str) -> dict:
    """Title, description, site name and picture of ``url``, remembered for a day (10 minutes when there is none)."""
    url = _https(url).split("#", 1)[0]
    key = "link-preview:1:" + hashlib.sha256(url.encode()).hexdigest()
    known = cache.get(key)
    if known is not None:
        return known
    if not _slots.acquire(blocking=False):
        raise DomainError("Too many previews at once. Try again.", code="preview_busy", status_code=503)
    try:
        result = _read(url)
    finally:
        _slots.release()
    cache.set(key, result, FOUND_FOR_SECONDS if result["title"] else MISSING_FOR_SECONDS)
    return result
