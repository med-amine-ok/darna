"""SVG uploads (cleaned, rendered to pixels, stored as WebP) and the quality rules of the compression."""

import io

import pytest
from PIL import Image

from apps.media.compress import ImageProfile, compress_image
from apps.media.models import MediaAsset
from apps.media.scanning import sniff_mime
from apps.media.storage import LocalStorage
from apps.media.svg import InvalidSvg, looks_like_svg, render_png, sanitize

from .test_media import full_upload

pytestmark = pytest.mark.django_db

LOGO = b"""<?xml version="1.0" encoding="UTF-8"?>
<!-- exported by a design tool -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
  <rect width="200" height="100" fill="#1e5aa0"/>
  <circle cx="100" cy="50" r="40" fill="#ffcc00"/>
</svg>"""

HOSTILE = b"""<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
  viewBox="0 0 10 10" onload="alert(1)">
  <script>alert(2)</script>
  <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>
  <image xlink:href="file:///etc/passwd" width="5" height="5"/>
  <image href="https://evil.example/track.png" width="5" height="5"/>
  <style>@import url(https://evil.example/a.css);</style>
  <rect id="r" width="10" height="10" fill="red" style="fill:url(https://evil.example/p)" onclick="x()"/>
  <use href="#r"/>
</svg>"""


@pytest.fixture(autouse=True)
def _local_media(settings, tmp_path):
    """Local backend in a temporary folder, stub scanner."""
    settings.MEDIA_STORAGE_BACKEND = "local"
    settings.MEDIA_LOCAL_ROOT = str(tmp_path)
    settings.MEDIA_SCANNER = "apps.media.scanning.StubScanner"


def test_svg_is_recognised_from_its_markup():
    """XML declaration, comments and doctype may come first; other text is not SVG."""
    assert looks_like_svg(LOGO[:4096]) and sniff_mime(LOGO[:4096]) == "image/svg+xml"
    assert sniff_mime(b"\xef\xbb\xbf  <svg xmlns='http://www.w3.org/2000/svg'/>") == "image/svg+xml"
    assert sniff_mime(b"<html><body>hi</body></html>") is None


def test_sanitize_removes_scripts_handlers_and_outside_links():
    """Only drawing remains: no script, foreignObject, on* handler, file or web link, CSS import."""
    text = sanitize(HOSTILE)
    for bad in ("script", "foreignObject", "onload", "onclick", "file:", "evil.example", "@import"):
        assert bad not in text, bad
    assert 'href="#r"' in text  # internal references keep working


def test_entity_bombs_and_non_svg_xml_are_refused():
    """Entity expansion is forbidden; an XML file that is not an SVG is refused."""
    bomb = b'<?xml version="1.0"?><!DOCTYPE s [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><svg xmlns="http://www.w3.org/2000/svg">&b;</svg>'
    with pytest.raises(InvalidSvg):
        sanitize(bomb)
    with pytest.raises(InvalidSvg):
        sanitize(b"<note><to>x</to></note>")


def test_svg_renders_sharp_at_the_requested_size_with_a_capped_canvas():
    """A vector drawing is rendered at the final size; a huge declared size is capped."""
    png = render_png(LOGO, 1024)
    assert Image.open(io.BytesIO(png)).size == (1024, 512)
    huge = b'<svg xmlns="http://www.w3.org/2000/svg" width="900000" height="900000"><rect width="9" height="9"/></svg>'
    assert max(Image.open(io.BytesIO(render_png(huge, 99999))).size) == 3000


def test_svg_logo_upload_is_stored_as_lossless_webp(user_client):
    """An SVG logo goes through the normal upload and is stored as WebP pixels, never as SVG."""
    media = full_upload(user_client, LOGO, purpose="avatar", mime="image/svg+xml", filename="logo.svg")
    assert media["status"] == "ready" and media["mime_type"] == "image/webp"
    asset = MediaAsset.objects.get(pk=media["id"])
    content = LocalStorage().read(asset.bucket, asset.storage_key)
    assert content[:4] == b"RIFF" and b"<svg" not in content
    assert b"VP8L" in content[:40]  # lossless WebP
    assert (asset.width, asset.height) == (1024, 512)


def test_hostile_svg_upload_is_cleaned_not_refused(user_client):
    """A drawing with scripts is cleaned and stored as a picture (the script never survives)."""
    media = full_upload(user_client, HOSTILE, purpose="avatar", mime="image/svg+xml", filename="x.svg")
    assert media["status"] == "ready" and media["mime_type"] == "image/webp"


def test_photos_lossy_high_quality_graphics_lossless():
    """JPEG photos become high quality lossy WebP; a flat PNG graphic becomes lossless WebP."""
    profile = ImageProfile(max_side=2560, quality=90)
    flat = io.BytesIO()
    Image.new("RGB", (800, 600), (30, 90, 160)).save(flat, format="PNG")
    graphic = compress_image(flat.getvalue(), profile, source_mime="image/png")
    assert b"VP8L" in graphic.data[:40]
    photo = io.BytesIO()
    Image.effect_noise((800, 600), 60).convert("RGB").save(photo, format="JPEG", quality=95)
    lossy = compress_image(photo.getvalue(), profile, source_mime="image/jpeg")
    assert b"VP8 " in lossy.data[:40]


def test_noisy_png_falls_back_to_lossy_when_lossless_is_far_bigger():
    """A photo saved as PNG would be huge losslessly: it is stored as high quality lossy WebP."""
    from PIL import ImageFilter

    base = Image.linear_gradient("L").resize((1200, 900)).convert("RGB")
    grain = Image.effect_noise((1200, 900), 40).convert("RGB").filter(ImageFilter.GaussianBlur(1.2))
    noisy = io.BytesIO()
    Image.blend(base, grain, 0.5).save(noisy, format="PNG")  # photo-like texture
    result = compress_image(noisy.getvalue(), ImageProfile(max_side=2560, quality=90), source_mime="image/png")
    assert b"VP8 " in result.data[:40]
