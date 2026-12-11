"""
Gzip for API answers (JSON, text, CSV), not for files that are already packed.

A search page or a listing is 5 to 10 times smaller once gzipped. Pictures,
PDFs and archives gain nothing, so they are passed through untouched (no
wasted CPU on Render's small instance). An answer that already has a
``Content-Encoding`` (from WhiteNoise, for example) is left as it is by
Django's ``GZipMiddleware``, which also pads its output against BREACH.
"""

from django.middleware.gzip import GZipMiddleware

COMPRESSIBLE = ("application/json", "application/problem+json", "application/vnd.oai.openapi", "text/")


class ApiGZipMiddleware(GZipMiddleware):
    """``GZipMiddleware`` limited to text answers."""

    def process_response(self, request, response):
        content_type = response.get("Content-Type", "")
        if not content_type.startswith(COMPRESSIBLE):
            return response
        return super().process_response(request, response)
