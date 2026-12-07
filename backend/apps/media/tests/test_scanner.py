"""ClamAV scanner (clamd INSTREAM) and the start-up check of MEDIA_SCANNER."""

import socket
import struct
import threading

import pytest

from apps.media.apps import check_scanner_setting
from apps.media.scanning import CLEAN, EICAR, ERROR, INFECTED, ClamdScanner, get_scanner


class FakeClamd:
    """A tiny clamd: reads one INSTREAM, answers FOUND for EICAR, OK otherwise; PING answers PONG."""

    def __init__(self, reply: bytes | None = None):
        self.server = socket.socket()
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(1)
        self.port = self.server.getsockname()[1]
        self.reply = reply
        self.received = b""
        threading.Thread(target=self._serve, daemon=True).start()

    def _read_exact(self, conn, n):
        out = b""
        while len(out) < n:
            part = conn.recv(n - len(out))
            if not part:
                break
            out += part
        return out

    def _serve(self):
        conn, _ = self.server.accept()
        with conn:
            command = b""
            while not command.endswith(b"\0"):
                command += conn.recv(1)
            if command == b"zPING\0":
                conn.sendall(b"PONG\0")
                return
            while True:
                size = struct.unpack("!L", self._read_exact(conn, 4))[0]
                if size == 0:
                    break
                self.received += self._read_exact(conn, size)
            if self.reply is not None:
                conn.sendall(self.reply)
            elif EICAR in self.received:
                conn.sendall(b"stream: Eicar-Signature FOUND\0")
            else:
                conn.sendall(b"stream: OK\0")
        self.server.close()


def test_clamd_scanner_clean_file_in_several_chunks():
    """A file bigger than one chunk is streamed whole and reported clean."""
    clamd = FakeClamd()
    data = b"x" * (ClamdScanner.CHUNK * 2 + 10)
    assert ClamdScanner("127.0.0.1", clamd.port, 5).scan(data) == CLEAN
    assert clamd.received == data


def test_clamd_scanner_infected_file():
    """The EICAR test file is reported infected."""
    clamd = FakeClamd()
    assert ClamdScanner("127.0.0.1", clamd.port, 5).scan(b"head " + EICAR) == INFECTED


def test_clamd_scanner_errors_are_never_clean():
    """No daemon, or an answer that is not OK/FOUND: error (the upload is refused, not accepted unchecked)."""
    free = socket.socket()
    free.bind(("127.0.0.1", 0))
    port = free.getsockname()[1]
    free.close()
    assert ClamdScanner("127.0.0.1", port, 1).scan(b"data") == ERROR
    clamd = FakeClamd(reply=b"INSTREAM size limit exceeded. ERROR\0")
    assert ClamdScanner("127.0.0.1", clamd.port, 5).scan(b"data") == ERROR


def test_clamd_ping():
    """check_storage can tell whether the daemon answers."""
    clamd = FakeClamd()
    assert ClamdScanner("127.0.0.1", clamd.port, 5).ping() is True


def test_scanner_setting_check(settings, monkeypatch):
    """A path that cannot be loaded, or the stub in production, is reported at start-up."""
    monkeypatch.delenv("MEDIA_SCANNER", raising=False)
    settings.DEBUG = True
    settings.MEDIA_SCANNER = "dotted.path.to.ClamAvScanner"
    assert [e.id for e in check_scanner_setting()] == ["media.W001"]  # development keeps running
    assert type(get_scanner()).__name__ == "StubScanner"
    settings.DEBUG = False
    assert [e.id for e in check_scanner_setting()] == ["media.E001"]  # production refuses to start
    settings.DEBUG = True
    settings.MEDIA_SCANNER = ""
    assert check_scanner_setting() == []
    assert type(get_scanner()).__name__ == "StubScanner"
    settings.DEBUG = False
    settings.MEDIA_UPLOADS_ENABLED = True
    assert [e.id for e in check_scanner_setting()] == ["media.E003"]
    settings.MEDIA_SCANNER = "apps.media.scanning.ClamdScanner"
    assert check_scanner_setting() == []
    settings.MEDIA_UPLOADS_ENABLED = False
    settings.MEDIA_SCANNER = ""
    assert check_scanner_setting() == []


@pytest.mark.parametrize("value", ["", None])
def test_empty_scanner_setting_falls_back_to_stub(settings, monkeypatch, value):
    """An empty MEDIA_SCANNER (setting and environment) is the development stub, not an import error."""
    settings.MEDIA_SCANNER = value
    monkeypatch.setenv("MEDIA_SCANNER", "")
    assert type(get_scanner()).__name__ == "StubScanner"


def test_upload_address_check_warns_when_development_sends_files_elsewhere(settings, monkeypatch):
    """With Cloudinary in development, a deployed upload address is reported (uploads would never finish)."""
    from apps.media.apps import check_upload_address

    monkeypatch.delenv("MEDIA_UPLOAD_BASE_URL", raising=False)
    settings.DEBUG = True
    settings.MEDIA_STORAGE_BACKEND = "cloudinary"
    settings.MEDIA_UPLOAD_BASE_URL = "https://bladus-api.onrender.com"
    assert [w.id for w in check_upload_address()] == ["media.W002"]
    settings.MEDIA_UPLOAD_BASE_URL = "http://localhost:8000"
    assert check_upload_address() == []
    settings.DEBUG = False
    settings.MEDIA_UPLOAD_BASE_URL = "https://bladus-api.onrender.com"
    assert check_upload_address() == []


@pytest.mark.parametrize(
    ("configured", "expected"),
    [
        ("", "https://bladus-real.onrender.com"),
        ("https://bladus-api.onrender.com", "https://bladus-real.onrender.com"),  # example value or typo
        ("https://bladus-real.onrender.com/", "https://bladus-real.onrender.com"),
        ("https://api.bladus.dz", "https://api.bladus.dz"),  # a custom domain is kept
    ],
)
def test_render_service_address_is_used_for_uploads(configured, expected):
    """On Render, uploads go to this service even when MEDIA_UPLOAD_BASE_URL is empty or another onrender address."""
    import os
    import subprocess
    import sys

    env = {**os.environ, "RENDER_EXTERNAL_URL": "https://bladus-real.onrender.com",
           "MEDIA_UPLOAD_BASE_URL": configured, "DJANGO_DEBUG": "True"}
    code = "import backend.settings as s; print(s.MEDIA_UPLOAD_BASE_URL)"
    out = subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, check=True)
    assert out.stdout.strip().splitlines()[-1] == expected


def test_replaced_upload_address_is_reported(settings):
    """The start-up check names the ignored value (media.W003) so it shows in the Render logs."""
    from apps.media.apps import check_upload_address

    settings.RENDER_EXTERNAL_URL = "https://bladus-real.onrender.com"
    settings.MEDIA_UPLOAD_BASE_URL_CONFIGURED = "https://bladus-api.onrender.com"
    settings.MEDIA_UPLOAD_BASE_URL = "https://bladus-real.onrender.com"
    assert [w.id for w in check_upload_address()] == ["media.W003"]


def test_pdf_with_bytes_before_its_header_is_recognised():
    """Some phone apps write a few bytes before %PDF- (allowed by the PDF standard)."""
    from apps.media.scanning import sniff_mime

    assert sniff_mime(b"\xef\xbb\xbf\r\n%PDF-1.7\n1 0 obj") == "application/pdf"
    assert sniff_mime(b"%PDF-1.4\n") == "application/pdf"
    assert sniff_mime(b"x" * 2000 + b"%PDF-1.4") is None
