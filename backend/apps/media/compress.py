"""
Shrink uploads before they are stored (keeps Cloudinary storage to the minimum).

- Images (any accepted format: JPEG, PNG, WebP, HEIC/HEIF, AVIF, GIF, BMP, TIFF)
  are turned upright, reduced so the longest side is at most ``max_side``
  pixels and re-encoded as WebP. Re-encoding drops every metadata block, GPS
  included (BR-MED-01). Transparency is kept (logos). Animated GIFs keep
  their first frame only.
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
PDF_IMAGE_QUALITY = 70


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


def open_image(data: bytes):
    """Decode ``data`` with Pillow, upright, first frame only. Raises :class:`InvalidImage`."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    _register_heif()
    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        image = Image.open(io.BytesIO(data))
        image.seek(0)
        image.load()
        image = ImageOps.exif_transpose(image)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError, EOFError) as exc:
        raise InvalidImage(str(exc)) from exc
    has_alpha = image.mode in ("RGBA", "LA", "PA") or (image.mode == "P" and "transparency" in image.info)
    return image.convert("RGBA" if has_alpha else "RGB")


def encode_webp(image, quality: int) -> bytes:
    """WebP bytes of ``image`` with no metadata (EXIF, XMP, ICC text chunks are not written)."""
    out = io.BytesIO()
    image.save(out, format="WEBP", quality=quality, method=6)
    return out.getvalue()


def compress_image(data: bytes, profile: ImageProfile) -> CompressedImage:
    """Upright, resized to ``profile.max_side`` at most, WebP at ``profile.quality``."""
    image = open_image(data)
    image.thumbnail((profile.max_side, profile.max_side))
    encoded = encode_webp(image, profile.quality)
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
