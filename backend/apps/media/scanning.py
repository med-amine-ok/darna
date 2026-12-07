"""
Virus scanning and file type sniffing (BR-MED-02, BR-MED-01).

The scanner is pluggable with ``MEDIA_SCANNER`` (dotted path of a class with
a ``scan(data: bytes) -> str`` method returning ``clean``, ``infected`` or
``error``). The default :class:`StubScanner` is for development and tests
only: it reports every file clean except one that contains the standard
EICAR test string, so the rejection path can be tested without ClamAV.
Production must plug a ClamAV scanner (07-architecture, ``media.scan_document``).
# TODO(config): move MEDIA_SCANNER to backend/settings.py.
"""

from django.utils.module_loading import import_string

from .storage import setting

# The industry standard harmless test "virus" (EICAR); every real scanner flags it.
EICAR = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"

CLEAN = "clean"
INFECTED = "infected"
ERROR = "error"


class StubScanner:
    """Development scanner: clean unless the EICAR test string is present. Not a real antivirus."""

    def scan(self, data: bytes) -> str:
        """``infected`` for the EICAR test file, ``clean`` otherwise."""
        return INFECTED if EICAR in data else CLEAN


class ClamdScanner:
    """
    ClamAV through its daemon (``clamd``) over TCP, with the ``INSTREAM`` command.

    No extra package: the file is sent in chunks on a socket. Settings (or
    environment): ``MEDIA_CLAMD_HOST`` (default ``127.0.0.1``),
    ``MEDIA_CLAMD_PORT`` (default 3310), ``MEDIA_CLAMD_TIMEOUT`` seconds
    (default 30). Any network or protocol problem answers ``error``, so the
    upload is refused (``scan_failed``) rather than accepted unchecked.
    """

    CHUNK = 64 * 1024

    def __init__(self, host: str | None = None, port: int | None = None, timeout: float | None = None):
        self.host = host or setting("MEDIA_CLAMD_HOST", "127.0.0.1")
        self.port = int(port or setting("MEDIA_CLAMD_PORT", "3310"))
        self.timeout = float(timeout or setting("MEDIA_CLAMD_TIMEOUT", "30"))

    def scan(self, data: bytes) -> str:
        """``clean``, ``infected`` or ``error`` for ``data``."""
        import socket
        import struct

        try:
            with socket.create_connection((self.host, self.port), timeout=self.timeout) as conn:
                conn.sendall(b"zINSTREAM\0")
                for start in range(0, len(data), self.CHUNK):
                    chunk = data[start:start + self.CHUNK]
                    conn.sendall(struct.pack("!L", len(chunk)) + chunk)
                conn.sendall(struct.pack("!L", 0))
                answer = b""
                while not answer.endswith(b"\0"):
                    part = conn.recv(4096)
                    if not part:
                        break
                    answer += part
        except OSError:
            return ERROR
        reply = answer.rstrip(b"\0").decode("utf-8", "replace").strip()
        if reply.endswith("OK"):
            return CLEAN
        if reply.endswith("FOUND"):
            return INFECTED
        return ERROR

    def ping(self) -> bool:
        """True when the daemon answers ``PONG`` (used by ``check_storage``)."""
        import socket

        try:
            with socket.create_connection((self.host, self.port), timeout=self.timeout) as conn:
                conn.sendall(b"zPING\0")
                return conn.recv(64).rstrip(b"\0").strip() == b"PONG"
        except OSError:
            return False


DEFAULT_SCANNER = "apps.media.scanning.StubScanner"


def scanner_path() -> str:
    """Dotted path of the configured scanner class (an empty value means the development stub)."""
    return setting("MEDIA_SCANNER", DEFAULT_SCANNER) or DEFAULT_SCANNER


def get_scanner():
    """
    Instance of the configured scanner class (default :class:`StubScanner`).

    In development (DEBUG) a path that cannot be loaded falls back to the stub
    (the start-up check warns about it); in production it raises.
    """
    from django.conf import settings

    try:
        return import_string(scanner_path())()
    except ImportError:
        if not settings.DEBUG:
            raise
        return StubScanner()


def sniff_mime(head: bytes) -> str | None:
    """
    Real type of a file from its first bytes, so a renamed file cannot pass (BR-MED-01, BR-MED-02).

    Returns one of the MIME types we accept, or ``None`` when unknown. SVG is
    recognised from its markup (give the first few KB); it is cleaned and
    rendered to pixels before storage (apps.media.svg), never kept as SVG.
    """
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head[4:8] == b"ftyp" and head[8:12] in (b"avif", b"avis"):
        return "image/avif"
    if head[4:8] == b"ftyp" and head[8:12] in (b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"):
        return "image/heic"
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if head[:2] == b"BM":
        return "image/bmp"
    if head[:4] in (b"II*\x00", b"MM\x00*"):
        return "image/tiff"
    if b"%PDF-" in head[:1024]:  # the standard allows a few bytes before the header (some phone apps add them)
        return "application/pdf"
    from .svg import looks_like_svg

    if looks_like_svg(head):
        return "image/svg+xml"
    return None
