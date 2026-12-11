"""
Tests of scripts/check-secrets.py (security audit point 17).

Run from the repository root:  python -m pytest scripts/test_check_secrets.py -q

Every fake secret is assembled at run time from pieces, so this file itself
contains nothing that looks like a key (the check scans it too).
"""

import importlib.util
import random
import string
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "check-secrets.py"
spec = importlib.util.spec_from_file_location("check_secrets", SCRIPT)
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)

rng = random.Random(17)


def rand(n, alphabet=string.ascii_letters + string.digits):
    return "".join(rng.choice(alphabet) for _ in range(n))


HEX = "0123456789abcdef"
FAKES = {
    "private key": "-----BEGIN " + "RSA PRIVATE" + " KEY-----",
    "AWS access key": "AKI" + "A" + rand(16, string.ascii_uppercase + string.digits),
    "Google API key": "AI" + "za" + rand(35),
    "Stripe live key": "sk" + "_live_" + rand(28),
    "GitHub token": "gh" + "p_" + rand(36),
    "Telegram bot token": "TELEGRAM_X = " + "1234567890" + ":AA" + rand(33),
    "Twilio API key": "S" + "K" + rand(32, HEX),
    "Cloudinary address with key": "cloudinary" + "://123456789012:" + rand(20) + "@mycloud",
    "database address with password": "postgres" + "://neondb_owner:" + rand(14) + "@ep-cool.neon.tech/db",
    "value of a secret setting": "HASH_PEP" + "PER=" + rand(40),
}
HARMLESS = [
    'password = serializers.CharField(write_only=True, max_length=128)',
    'autoComplete={isSignup ? "new-password" : "current-password"}',
    'DATABASE_URL=postgres://postgres:postgres@localhost:5432/bladus',
    'SECRET_KEY=change-me-to-a-long-random-value',
    'TELEGRAM_BOT_TOKEN=',
    "token = os.environ.get('TELEGRAM_BOT_TOKEN', '')",
    'const secret = process.env.DARNA_SESSION_SECRET;',
    'HASH_PEPPER=your-pepper-here',
]


@pytest.mark.parametrize("kind", FAKES)
def test_each_kind_of_secret_is_caught_without_showing_it(kind):
    line = FAKES[kind]
    findings = cs.scan_text("app/config.py", f"x = 1\n{line}\n")
    assert findings == [("app/config.py", 2, kind)]


@pytest.mark.parametrize("line", HARMLESS)
def test_ordinary_code_and_examples_pass(line):
    assert cs.scan_text("app/config.py", line) == []


def test_the_ignore_mark_allows_one_line():
    line = FAKES["Stripe live key"] + "  # secret-scan: ignore"
    assert cs.scan_text("app/config.py", line) == []


@pytest.mark.parametrize("path, blocked", [
    (".env", True), ("backend/.env", True), ("frontend/.env.local", True), ("deploy/server.pem", True),
    ("backend/db.sqlite3", True), ("backend/.env.example", False), ("frontend/.env.example", False),
])
def test_secret_files_are_refused_by_name(path, blocked):
    assert bool(cs.scan_file(path, b"anything")) is blocked


def test_made_up_passwords_in_tests_pass_but_real_formats_do_not():
    assert cs.scan_text("backend/apps/x/tests/test_y.py", "STAFF_PASSWORD = 'Str0ng-staff-pass-123'") == []
    assert cs.scan_text("backend/apps/x/tests/test_y.py", FAKES["AWS access key"]) != []


def test_the_command_blocks_and_never_prints_the_value(tmp_path):
    secret = FAKES["value of a secret setting"]
    target = tmp_path / "settings.env.txt"
    target.write_text(secret + "\n", encoding="utf-8")
    run = subprocess.run([sys.executable, str(SCRIPT), str(target)], capture_output=True, text=True)
    assert run.returncode == 1
    assert "value of a secret setting" in run.stdout
    assert secret.split("=", 1)[1] not in run.stdout + run.stderr


def test_the_whole_repository_is_clean_today():
    run = subprocess.run([sys.executable, str(SCRIPT), "--all"], capture_output=True, text=True, cwd=ROOT)
    assert run.returncode == 0, run.stdout
