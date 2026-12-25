"""Tests of link previews. ``fetch_public_page`` is replaced, except in the address tests: no test touches the network."""

import base64
import io
import time

import pytest
from PIL import Image

from apps.audit.models import AuditEvent
from apps.core import netguard
from apps.core.errors import DomainError
from apps.core.netguard import FetchResult
from apps.core.tests.test_netguard import FakeResponse, fake_dns
from apps.messaging import link_preview
from conftest import client_for

pytestmark = pytest.mark.django_db

URL = "/api/v1/link-previews"
PAGE = """<html><head><title>Fallback</title>
<meta property="og:title" content="Villa &amp; Sea"><meta name="description" content="Call 0555 12 34 56
 now"><meta property="og:site_name" content="Example"><meta property="og:image" content="/p.png"></head></html>"""


def png(size=(400, 200)) -> bytes:
    """A PNG of one color."""
    out = io.BytesIO()
    Image.new("RGB", size, "red").save(out, "PNG")
    return out.getvalue()


@pytest.fixture
def web(monkeypatch):
    """Pages by URL (anything else is unreachable), with the list of URLs asked."""
    pages, asked = {}, []

    def fetch(url, **kwargs):
        """Answer from ``pages``."""
        asked.append(url)
        if url not in pages:
            raise DomainError("no", code="fetch_failed", status_code=502)
        body, content_type = pages[url]
        return FetchResult(url=url, status=200, headers={"content-type": content_type}, body=body)

    monkeypatch.setattr(link_preview, "fetch_public_page", fetch)
    return pages, asked


def ask(client, url):
    """``POST /link-previews``."""
    return client.post(URL, {"url": url}, format="json")


def test_preview_of_a_page(user_client, web):
    """Title, masked description (BR-MSG-01), site name and a small inline picture; http is read as https; cached."""
    pages, asked = web
    pages["https://example.com/a"] = (PAGE.encode(), "text/html; charset=utf-8")
    pages["https://example.com/p.png"] = (png(), "image/png")
    answer = ask(user_client, "http://example.com/a#part")
    assert answer.status_code == 200, answer.data
    assert answer.data["title"] == "Villa & Sea" and answer.data["site_name"] == "Example"
    assert answer.data["description"] == "Call 0555 ** ** ** now"
    kind, data = answer.data["image"].split(",")
    assert kind == "data:image/webp;base64"
    assert Image.open(io.BytesIO(base64.b64decode(data))).size == link_preview.IMAGE_SIZE
    assert ask(user_client, "https://example.com/a").data == answer.data
    assert asked == ["https://example.com/a", "https://example.com/p.png"]


def test_title_tag_and_charset(user_client, web):
    """Without og tags the title tag is used, in the charset of the page."""
    web[0]["https://example.com/"] = ("<title>Été</title>".encode("latin-1"), "text/html; charset=ISO-8859-1")
    assert ask(user_client, "https://example.com/").data == {**link_preview.EMPTY, "title": "Été"}


@pytest.mark.parametrize("page", [None, (b"%PDF", "application/pdf"), (b"<p>no title</p>", "text/html")])
def test_nothing_to_show(user_client, web, page):
    """An unreachable page, a file and a page without title give an empty preview, not an error."""
    if page:
        web[0]["https://example.com/"] = page
    answer = ask(user_client, "https://example.com/")
    assert answer.status_code == 200 and answer.data == link_preview.EMPTY


@pytest.mark.parametrize("body", [b"not a picture", png((5000, 3000))], ids=["broken", "huge"])
def test_bad_or_huge_picture_is_left_out(user_client, web, body):
    """The texts stay when the picture cannot be used."""
    web[0]["https://example.com/a"] = (PAGE.encode(), "text/html")
    web[0]["https://example.com/p.png"] = (body, "image/png")
    data = ask(user_client, "https://example.com/a").data
    assert data["title"] and data["image"] is None


def test_access_and_limits(api, user_client, admin_user, web):
    """Signed-in people only; a bad body is a 400; a staff preview is no activity; busy is a 503."""
    assert ask(api, "https://example.com/").status_code == 401
    assert ask(user_client, "").status_code == 400
    assert ask(user_client, "https://example.com/" + "a" * 2048).status_code == 400
    before = AuditEvent.objects.count()
    assert ask(client_for(admin_user), "https://example.com/").status_code == 200
    assert AuditEvent.objects.count() == before
    assert link_preview._slots.acquire(blocking=False) and link_preview._slots.acquire(blocking=False)
    try:
        assert ask(user_client, "https://example.com/other").status_code == 503
    finally:
        link_preview._slots.release()
        link_preview._slots.release()


class FakeConnection:
    """Stand-in for the pinned connection; ``answers`` maps ``host/path`` to a response."""

    answers: dict = {}
    opened: list = []
    sock = None

    def __init__(self, host, address, port, timeout):
        self.host = host
        self.opened.append((host, address))

    def connect(self):
        """Nothing to open."""

    def request(self, method, path, headers):
        """Choose the answer."""
        self.response = self.answers[self.host + path]

    def getresponse(self):
        """The chosen answer."""
        return self.response

    def close(self):
        """Nothing to release."""


@pytest.fixture
def connections(monkeypatch):
    """Replace the connection and the DNS of ``netguard``."""
    fake_dns(monkeypatch, {"a.example.com": ["93.184.216.34"], "b.example.com": ["93.184.216.35"],
                           "inside.example.com": ["10.0.0.7"]})
    monkeypatch.setattr(FakeResponse, "read1", FakeResponse.read, raising=False)
    monkeypatch.setattr(FakeConnection, "opened", [])
    monkeypatch.setattr(FakeConnection, "answers", {
        "a.example.com/ok": FakeResponse(302, headers={"Location": "https://b.example.com/x"}),
        "b.example.com/x": FakeResponse(200, body=b"x" * 50),
        "a.example.com/bad": FakeResponse(302, headers={"Location": "https://inside.example.com/"}),
        "a.example.com/plain": FakeResponse(302, headers={"Location": "http://b.example.com/x"}),
        "a.example.com/loop": FakeResponse(302, headers={"Location": "/loop"}),
    })
    monkeypatch.setattr(netguard, "_PinnedHTTPSConnection", FakeConnection)
    return FakeConnection.opened


def test_br_sec_ssrf_redirects_are_checked_at_every_hop(connections):
    """Another public host is followed; a private address, plain http and a loop are refused before connecting."""
    def fetch(path, **kwargs):
        return netguard.fetch_public_page(f"https://a.example.com{path}", deadline=time.monotonic() + 5, **kwargs)

    assert fetch("/ok", max_bytes=10, stop_at=b"</head").body == b"x" * 10
    assert connections == [("a.example.com", "93.184.216.34"), ("b.example.com", "93.184.216.35")]
    for path in ("/bad", "/plain", "/loop"):
        with pytest.raises(DomainError) as exc:
            fetch(path, max_bytes=10)
        assert exc.value.code == "unsafe_url"
    assert "inside.example.com" not in [host for host, _ in connections]


def test_reading_stops_at_the_marker_and_keeps_what_arrived():
    """The marker may be cut between two reads; a connection cut later keeps the first part, cut at once is an error."""
    class Stream:
        def __init__(self, *chunks):
            self.chunks = list(chunks)

        def read1(self, size):
            """Next chunk, or the cut."""
            if not self.chunks:
                raise TimeoutError
            return self.chunks.pop(0)

    stream = Stream(b"<head>a</HE", b"AD><body>", b"never read")
    assert netguard._read_until(stream, 1000, b"</head") == b"<head>a</HEAD><body>" and len(stream.chunks) == 1
    assert netguard._read_until(Stream(b"<head>a"), 1000, b"</head") == b"<head>a"
    with pytest.raises(TimeoutError):
        netguard._read_until(Stream(), 1000, b"</head")


def test_deadline_already_passed(connections):
    """No connection is opened after the deadline."""
    with pytest.raises(DomainError) as exc:
        netguard.fetch_public_page("https://a.example.com/ok", deadline=time.monotonic() - 1, max_bytes=10)
    assert exc.value.code == "fetch_failed" and connections == []
