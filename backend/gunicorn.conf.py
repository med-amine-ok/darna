"""
Gunicorn settings (loaded automatically: gunicorn reads ./gunicorn.conf.py).

Tuned for Render's free instance (512 MB, 0.1 CPU) talking to Neon over the
network: requests spend most of their time waiting for the database, so a few
threads per worker serve more visitors without more memory. Flags given on the
command line (for example ``--workers 2 --timeout 60``) still win over this file.
Every value can be changed with an environment variable, no code change.
"""

import os

bind = f"0.0.0.0:{os.environ.get('PORT', '8000')}"

# 2 processes x 4 threads = up to 8 requests at once (sync workers served 2).
workers = int(os.environ.get("WEB_CONCURRENCY", "2"))
worker_class = "gthread"
threads = int(os.environ.get("GUNICORN_THREADS", "4"))

# Load Django once before forking: workers share that memory and start faster
# after Render wakes the instance.
preload_app = os.environ.get("GUNICORN_PRELOAD", "1") == "1"

# Restart a worker after ~1000 requests (with jitter) so memory stays flat on 512 MB.
max_requests = int(os.environ.get("GUNICORN_MAX_REQUESTS", "1000"))
max_requests_jitter = int(os.environ.get("GUNICORN_MAX_REQUESTS_JITTER", "100"))

# A cold Neon compute can take a few seconds to answer the first query.
timeout = int(os.environ.get("GUNICORN_TIMEOUT", "60"))
graceful_timeout = 20
keepalive = 5

accesslog = "-"
# One line per request with its duration in milliseconds (%(M)s), for example:
# 10.0.0.1 "GET /api/v1/listings?page=1 HTTP/1.1" 200 5123 87ms
access_log_format = '%(h)s "%(r)s" %(s)s %(b)s %(M)sms'
errorlog = "-"
loglevel = os.environ.get("GUNICORN_LOG_LEVEL", "info")
