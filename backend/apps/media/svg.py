"""
SVG pictures, made safe and turned into pixels before anything else (BR-MED-01).

An SVG is a text file that can carry scripts, event handlers, links to
other files (on the server or the web) and XML tricks (entity bombs). It is
therefore never stored or shown as it was sent:

1. it is parsed with ``defusedxml`` (no external entities, no entity bombs);
2. scripts, ``foreignObject`` (embedded HTML), event handlers (``on...``)
   and every link that is not internal (``#id``) or an embedded picture
   (``data:image/png|jpeg|gif|webp``) are removed;
3. the cleaned drawing is rendered by resvg (a self-contained renderer that
   does not run scripts or fetch anything), at a size capped by
   :data:`MAX_RENDER_SIDE`;
4. only the resulting picture goes on to the normal compression (WebP).
"""

import re

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException

# Longest side the drawing is rendered at before the purpose's own resize.
MAX_RENDER_SIDE = 3000
# Side used when the SVG gives no usable size.
DEFAULT_SIDE = 1024
# Biggest SVG text accepted (bytes); real logos and drawings are far smaller.
MAX_SVG_BYTES = 5 * 1024 * 1024

SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"
_DROP_TAGS = {"script", "foreignobject", "iframe", "embed", "object", "audio", "video", "handler", "listener"}
_SAFE_DATA_IMAGE = re.compile(r"^data:image/(png|jpeg|jpg|gif|webp);base64,", re.IGNORECASE)
_HEAD_RE = re.compile(rb"^\s*(<\?xml[^>]*\?>\s*)?(<!--.*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]", re.IGNORECASE | re.DOTALL)
_NUMBER_RE = re.compile(r"^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$")


class InvalidSvg(Exception):
    """The SVG cannot be read safely or rendered."""


def looks_like_svg(head: bytes) -> bool:
    """True when the first bytes are an SVG document (optional XML declaration, comments, doctype)."""
    return bool(_HEAD_RE.match(head.lstrip(b"\xef\xbb\xbf")))


def _local(tag: str) -> str:
    """Tag or attribute name without its namespace, lower case."""
    return tag.rsplit("}", 1)[-1].lower()


def sanitize(data: bytes) -> str:
    """The cleaned SVG text (see the module notes). Raises :class:`InvalidSvg`."""
    if len(data) > MAX_SVG_BYTES:
        raise InvalidSvg("SVG too large.")
    try:
        root = SafeET.fromstring(data, forbid_dtd=False, forbid_entities=True, forbid_external=True)
    except (DefusedXmlException, SafeET.ParseError, ValueError) as exc:
        raise InvalidSvg(f"Unreadable SVG: {exc}") from exc
    if _local(root.tag) != "svg":
        raise InvalidSvg("Not an SVG document.")

    def clean(element) -> None:
        for child in list(element):
            if not isinstance(child.tag, str) or _local(child.tag) in _DROP_TAGS:
                element.remove(child)
                continue
            clean(child)
        for name in list(element.attrib):
            local = _local(name)
            value = element.attrib[name].strip()
            if local.startswith("on"):
                del element.attrib[name]
            elif local == "href" and not (value.startswith("#") or _SAFE_DATA_IMAGE.match(value)):
                del element.attrib[name]
            elif local == "style" and re.search(r"url\(\s*['\"]?(?!#)", value, re.IGNORECASE):
                del element.attrib[name]  # CSS links to files or the web
        if _local(element.tag) == "style" and element.text and re.search(r"@import|url\(\s*['\"]?(?!#)", element.text, re.I):
            element.text = ""

    clean(root)
    from xml.etree import ElementTree as StdET

    StdET.register_namespace("", SVG_NS)
    StdET.register_namespace("xlink", XLINK_NS)
    return StdET.tostring(root, encoding="unicode")


def _length(value: str | None) -> float | None:
    """A plain or ``px`` length, else None (percentages and other units count as unknown)."""
    match = _NUMBER_RE.match(value or "")
    return float(match.group(1)) if match and float(match.group(1)) > 0 else None


def intrinsic_size(svg_text: str) -> tuple[float, float]:
    """Width and height the drawing declares (width/height, else viewBox, else a square default)."""
    from xml.etree import ElementTree as StdET

    root = StdET.fromstring(svg_text)
    width, height = _length(root.get("width")), _length(root.get("height"))
    box = [float(n) for n in re.split(r"[\s,]+", (root.get("viewBox") or "").strip()) if n] if root.get("viewBox") else []
    if len(box) == 4 and box[2] > 0 and box[3] > 0:
        ratio = box[3] / box[2]
        if width and not height:
            height = width * ratio
        elif height and not width:
            width = height / ratio
        elif not width and not height:
            width, height = box[2], box[3]
    if not width or not height:
        return float(DEFAULT_SIDE), float(DEFAULT_SIDE)
    return width, height


def render_png(data: bytes, target_side: int) -> bytes:
    """
    PNG bytes of a cleaned SVG whose longest side is ``target_side`` pixels
    (capped by :data:`MAX_RENDER_SIDE`). Vector drawings are rendered at the
    final size, so they stay sharp. Raises :class:`InvalidSvg`.
    """
    try:
        import resvg_py
    except ImportError as exc:  # the dependency is in requirements.txt
        raise InvalidSvg("SVG renderer not installed.") from exc
    text = sanitize(data)
    width, height = intrinsic_size(text)
    side = max(1, min(int(target_side), MAX_RENDER_SIDE))
    scale = side / max(width, height)
    out_w, out_h = max(1, round(width * scale)), max(1, round(height * scale))
    try:
        png = resvg_py.svg_to_bytes(svg_string=text, width=out_w, height=out_h)
    except (ValueError, OSError) as exc:
        raise InvalidSvg(f"SVG could not be rendered: {exc}") from exc
    if not png:
        raise InvalidSvg("SVG rendered nothing.")
    return bytes(png)

