"""
Shrink uploads before they are stored (keeps Cloudinary storage to the minimum).

- Images (any accepted format: JPEG, PNG, WebP, HEIC/HEIF, AVIF, GIF, BMP,
  TIFF, and SVG once made safe and rendered by :mod:`apps.media.svg`) are
  turned upright, reduced (Lanczos) so the longest side is at most
  ``max_side`` pixels and re-encoded as WebP without visible loss:
  photos (JPEG, HEIC, AVIF, WebP) at a high quality, graphics (PNG, GIF,
  BMP, TIFF, SVG) losslessly, unless lossless is far bigger than the high
  quality version (then the "graphic" is really a photo). Re-encoding drops
  every metadata block, GPS included (BR-MED-01). Transparency is kept
  (logos). Animated GIFs keep their first frame only.
- PDFs keep their pages and text: content streams are deflated, duplicate
  objects merged, embedded photos re-encoded at a lower JPEG quality and the
  document information (author, software) removed. When this does not make
  the file smaller, the original bytes are kept.

Called by :func:`apps.media.services.complete_upload` after the virus scan,
so only checked files are decoded here.
"""

import io
import logging
from dataclasses import dataclass

logger = logging.getLogger(__name__)

# Refuse images bigger than this many pixels (decompression bombs).
MAX_IMAGE_PIXELS = 60_000_000
# JPEG quality of the photos embedded in a PDF after compression.
PDF_IMAGE_QUALITY = 80
# Graphics (flat colours, text, transparency) are kept lossless...
GRAPHIC_TYPES = {"image/png", "image/gif", "image/bmp", "image/tiff", "image/svg+xml"}
# ...unless lossless is more than this many times the high quality lossy version.
LOSSLESS_MAX_RATIO = 1.5
# WebP encoder effort (0 fastest, 6 slowest). 2 is about 5 times faster than 6 for files only a
# few percent bigger at the same quality: a phone photo must be ready within the website's wait,
# on a small server. Lossless uses a light effort for the same reason (same size, far faster).
WEBP_METHOD = 2
LOSSLESS_EFFORT = 25


@dataclass(frozen=True)
class ImageProfile:
    """How hard to shrink an image: longest side in pixels and WebP quality (0 to 100)."""

    max_side: int
    quality: int


@dataclass
class CompressedImage:
    """Result of :func:`compress_image`: WebP bytes, final size in pixels and the decoded picture."""

    data: bytes
    width: int
    height: int
    image: object  # PIL.Image.Image, used for the perceptual hash and renditions


class InvalidImage(Exception):
    """The bytes cannot be decoded as a picture (or the picture is too big)."""


def _register_heif() -> None:
    """Teach Pillow to open HEIC/HEIF (iPhone photos) when pillow-heif is installed."""
    try:
        from pillow_heif import register_heif_opener
    except ImportError:  # optional: without it HEIC uploads are rejected as invalid_image
        return
    register_heif_opener()


def open_image(data: bytes, max_side: int | None = None):
    """
    Decode ``data`` with Pillow, upright, first frame only. Raises :class:`InvalidImage`.

    With ``max_side``, a JPEG far bigger than needed is decoded directly at a
    smaller scale (never below ``max_side``), which is much faster for phone photos.
    """
    from PIL import Image, ImageOps, UnidentifiedImageError

    _register_heif()
    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        image = Image.open(io.BytesIO(data))
        image.seek(0)
        if max_side and image.format == "JPEG":
            image.draft("RGB", (max_side, max_side))
        image.load()
        image = ImageOps.exif_transpose(image)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError, EOFError) as exc:
        raise InvalidImage(str(exc)) from exc
    has_alpha = image.mode in ("RGBA", "LA", "PA") or (image.mode == "P" and "transparency" in image.info)
    return image.convert("RGBA" if has_alpha else "RGB")


def encode_webp(image, quality: int, lossless: bool = False) -> bytes:
    """WebP bytes of ``image`` with no metadata (EXIF, XMP, ICC text chunks are not written)."""
    out = io.BytesIO()
    if lossless:
        image.save(out, format="WEBP", lossless=True, quality=LOSSLESS_EFFORT, method=WEBP_METHOD)
    else:
        image.save(out, format="WEBP", quality=quality, method=WEBP_METHOD)
    return out.getvalue()


def compress_image(data: bytes, profile: ImageProfile, source_mime: str | None = None) -> CompressedImage:
    """
    Upright, resized to ``profile.max_side`` at most, WebP without visible loss.

    ``source_mime`` is the checked type of the upload: SVG is first made safe
    and rendered at the final size; graphics are kept lossless when that is
    reasonable (see the module notes).
    """
    from PIL import Image

    if source_mime == "image/svg+xml":
        from .svg import InvalidSvg, render_png

        try:
            data = render_png(data, profile.max_side)
        except InvalidSvg as exc:
            raise InvalidImage(str(exc)) from exc
    image = open_image(data, profile.max_side)
    image.thumbnail((profile.max_side, profile.max_side), Image.Resampling.LANCZOS)
    encoded = encode_webp(image, profile.quality)
    if source_mime in GRAPHIC_TYPES:
        lossless = encode_webp(image, profile.quality, lossless=True)
        if len(lossless) <= len(encoded) * LOSSLESS_MAX_RATIO:
            encoded = lossless
    return CompressedImage(data=encoded, width=image.width, height=image.height, image=image)


def compress_pdf(data: bytes) -> bytes:
    """Smaller copy of a PDF, or ``data`` itself when it cannot be read or does not shrink."""
    try:
        from pypdf import PdfReader, PdfWriter

        writer = PdfWriter(clone_from=PdfReader(io.BytesIO(data)))
        for page in writer.pages:
            for picture in page.images:
                try:
                    picture.replace(picture.image, quality=PDF_IMAGE_QUALITY)
                except Exception:  # unusual colour spaces or masks: keep that picture as it is
                    continue
            page.compress_content_streams(level=9)
        writer.metadata = None
        writer.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
        out = io.BytesIO()
        writer.write(out)
        smaller = out.getvalue()
    except Exception as exc:  # a damaged but clean PDF is still stored, just not compressed
        logger.warning("PDF compression skipped: %s", exc)
        return data
    return smaller if len(smaller) < len(data) else data
