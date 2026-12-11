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
- PDFs keep their pages and text, but lose everything that can act on its
  own (security audit point 12): JavaScript, actions run on opening or on a
  click (launch a program, open another file, send form data), embedded
  files, media players and XFA forms. Then content streams are deflated,
  duplicate objects merged, embedded photos re-encoded at a lower JPEG
  quality and the document information (author, software) removed. The
  cleaned copy is always the one stored, even when it is not smaller. A PDF
  that cannot be read (damaged, or locked with a password) cannot be cleaned,
  so it is refused (:class:`InvalidPdf`) rather than stored as it came.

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


class InvalidPdf(ValueError):
    """The PDF cannot be read, so its active content cannot be removed: it must not be stored."""


# Actions that run code, open a program or another file, play media or send data away.
# Plain links (/URI) and moves inside the document (/GoTo) are harmless and kept.
PDF_ACTIVE_ACTIONS = {
    "/JavaScript", "/Launch", "/SubmitForm", "/ImportData", "/ResetForm", "/GoToR", "/GoToE",
    "/Rendition", "/RichMediaExecute", "/Sound", "/Movie", "/Hide", "/SetOCGState",
}
# Annotations that embed files, media or 3D content.
PDF_ACTIVE_ANNOTATIONS = {"/RichMedia", "/Screen", "/Movie", "/Sound", "/FileAttachment", "/3D"}
# Keys that hold a script or an action run automatically.
PDF_ACTIVE_KEYS = ("/JS", "/AA", "/OpenAction")


def _is_active_action(value) -> bool:
    from pypdf.generic import DictionaryObject

    action = value.get_object() if hasattr(value, "get_object") else value
    return isinstance(action, DictionaryObject) and action.get("/S") in PDF_ACTIVE_ACTIONS


def _strip_dict(obj, removed: list) -> None:
    """Remove active keys, actions and annotations from one object and its direct children."""
    from pypdf.generic import ArrayObject, DictionaryObject, NameObject, StreamObject

    if isinstance(obj, DictionaryObject):
        # Attachments: drop the link to the file and empty the file itself, so its bytes are not kept.
        if "/EF" in obj:
            del obj["/EF"]
            removed.append("/EF")
        if isinstance(obj, StreamObject) and obj.get("/Type") == "/EmbeddedFile" and obj.get_data():
            obj.set_data(b"")
            removed.append("/EmbeddedFile")
        for key in PDF_ACTIVE_KEYS:
            if key in obj:
                del obj[key]
                removed.append(key)
        for key in ("/A", "/Next"):
            if key in obj:
                value = obj[key]
                target = value.get_object() if hasattr(value, "get_object") else value
                if isinstance(target, ArrayObject):
                    kept = ArrayObject(item for item in target if not _is_active_action(item))
                    if len(kept) != len(target):
                        removed.append(key)
                        obj[NameObject(key)] = kept
                elif _is_active_action(value):
                    del obj[key]
                    removed.append(key)
        if "/Annots" in obj:
            annots = obj["/Annots"].get_object()
            if isinstance(annots, ArrayObject):
                kept = ArrayObject(
                    a for a in annots
                    if not (isinstance(a.get_object(), DictionaryObject)
                            and a.get_object().get("/Subtype") in PDF_ACTIVE_ANNOTATIONS)
                )
                if len(kept) != len(annots):
                    removed.append("/Annots")
                    obj[NameObject("/Annots")] = kept
        children = list(obj.values())
    elif isinstance(obj, ArrayObject):
        children = list(obj)
    else:
        return
    for child in children:  # direct children only: indirect objects are visited from the object list
        if isinstance(child, (DictionaryObject, ArrayObject)):
            _strip_dict(child, removed)


def strip_active_content(writer) -> int:
    """Remove scripts, automatic and dangerous actions, embedded files and media from a PdfWriter."""
    removed: list[str] = []
    root = writer._root_object
    names = root.get("/Names")
    if names is not None:
        names = names.get_object()
        for key in ("/JavaScript", "/EmbeddedFiles"):
            if key in names:
                del names[key]
                removed.append(key)
    form = root.get("/AcroForm")
    if form is not None and "/XFA" in form.get_object():
        del form.get_object()["/XFA"]
        removed.append("/XFA")
    for obj in list(writer._objects):
        if obj is not None:
            _strip_dict(obj, removed)
    return len(removed)


def compress_pdf(data: bytes) -> bytes:
    """
    Clean, smaller copy of a PDF: active content removed (see the module notes),
    then compressed. Raises :class:`InvalidPdf` when the file cannot be read.
    """
    from pypdf import PdfReader, PdfWriter

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise InvalidPdf("locked with a password")
        writer = PdfWriter(clone_from=reader)
        removed = strip_active_content(writer)
    except InvalidPdf:
        raise
    except Exception as exc:  # noqa: BLE001 (any parser failure means "cannot be cleaned")
        raise InvalidPdf(type(exc).__name__) from exc
    if removed:
        logger.warning("Removed %s piece(s) of active content (scripts, actions, attachments) from an uploaded PDF.",
                       removed)
    for page in writer.pages:
        try:
            for picture in page.images:
                try:
                    picture.replace(picture.image, quality=PDF_IMAGE_QUALITY)
                except Exception:  # noqa: BLE001 (unusual colour spaces or masks: keep that picture)
                    continue
            page.compress_content_streams(level=9)
        except Exception:  # noqa: BLE001 (compression is a bonus; the cleaning above already happened)
            continue
    writer.metadata = None
    try:
        writer.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
    except Exception:  # noqa: BLE001
        logger.warning("PDF duplicate merging skipped.")
    out = io.BytesIO()
    try:
        writer.write(out)
    except Exception as exc:  # noqa: BLE001
        raise InvalidPdf(type(exc).__name__) from exc
    return out.getvalue()
