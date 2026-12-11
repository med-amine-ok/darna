#!/usr/bin/env python3
"""
BLADUS secret check (security audit 2026-12-11, point 17).

Stops a commit (or a GitHub Actions run) when files contain something that looks
like a real key, token or password, or when a secret file itself (.env, private
key, database file) is about to be committed. It prints the file, the line and
the kind of secret, never the value.

    python scripts/check-secrets.py              # staged changes (what the pre-commit hook runs)
    python scripts/check-secrets.py --all        # every file tracked by Git (GitHub Actions)
    python scripts/check-secrets.py FILE ...     # only these files

A line that holds a harmless look-alike (a test value, a documented example)
can be allowed by adding the words  secret-scan: ignore  in a comment on that line.

Setup once per clone (turns the hook on):

    git config core.hooksPath .githooks

Standard library only: nothing to install.
"""

from __future__ import annotations

import fnmatch
import math
import re
import subprocess
import sys
from pathlib import PurePosixPath

IGNORE_MARK = "secret-scan: ignore"

# Files that must never be committed, whatever they contain.
FORBIDDEN_FILES = [
    ".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519",
    "credentials.json", "service-account*.json", "*.sqlite3", "*.sqlite", "*.db", "*.dump", "*.sql.gz",
]
ALLOWED_FILES = [".env.example", "*.env.example", ".env.sample", ".env.template"]

# Files never scanned for content (pictures, fonts, lock files full of hashes).
SKIP_CONTENT = [
    "*.png", "*.jpg", "*.jpeg", "*.gif", "*.webp", "*.avif", "*.ico", "*.jfif", "*.pdf", "*.woff", "*.woff2",
    "*.ttf", "*.otf", "*.eot", "*.mp4", "*.zip", "*.gz", "package-lock.json", "yarn.lock", "pnpm-lock.yaml",
    "*.min.js", "*.map",
]

# (kind of secret, pattern). Specific formats first: they are certain.
RULES = [
    ("private key", re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY")),
    ("AWS access key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b")),
    ("Google OAuth client secret", re.compile(r"\bGOCSPX-[0-9A-Za-z_\-]{20,}")),
    ("Stripe live key", re.compile(r"\b(?:sk|rk)_live_[0-9A-Za-z]{20,}")),
    ("GitHub token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})")),
    ("Slack token", re.compile(r"\bxox[abposr]-[A-Za-z0-9-]{10,}")),
    ("Telegram bot token", re.compile(r"\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b")),
    ("Twilio API key", re.compile(r"\bSK[0-9a-f]{32}\b")),
    ("SendGrid key", re.compile(r"\bSG\.[\w-]{22}\.[\w-]{43}\b")),
    ("Cloudinary address with key", re.compile(r"cloudinary://\d{6,}:[A-Za-z0-9_-]{12,}@")),
    ("database address with password",
     re.compile(r"\b(?:postgres(?:ql)?|mysql|mariadb|redis|rediss|amqp|mongodb(?:\+srv)?)://[^:\s/@]+:([^@\s]{8,})@")),
    ("JSON web token", re.compile(r"\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}")),
    # NAME = value, where NAME says secret and the value looks random (checked below).
    ("value of a secret setting", re.compile(
        r"(?i)\b[A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|PASSPHRASE|TOKEN|API_?KEY|PRIVATE_?KEY|PEPPER|AUTH_?KEY|"
        r"ACCESS_?KEY|CLIENT_?SECRET|INTEGRATION_KEYS)[A-Z0-9_]*\b[\"']?\s*[:=]\s*[\"']?([^\s\"'#,;)]{16,})")),
]

# Words that show a value is an example, a test value or read from somewhere else.
PLACEHOLDER = re.compile(
    r"(?i)example|sample|placeholder|changeme|change-me|change_me|your[-_]|<|>|\$\{|\{\{|xxxx|\*\*\*|dummy|fake|"
    r"test|dev[-_]|local[-_]|not[-_]?a[-_]?secret|process\.env|os\.environ|env\(|getenv|settings\.|config\.|"
    r"import\.meta|secrets\.|vars\.|\(\)|^[a-z_.]+$|^[A-Z_]+$|^(?:true|false|none|null)$"
)
# For database addresses, the password part alone.
DB_PLACEHOLDER = re.compile(r"(?i)^(?:password|passw0rd|postgres|secret|pass|pwd|user|root|admin|changeme|\*+|x+)$")


def _entropy(value: str) -> float:
    counts = {c: value.count(c) for c in set(value)}
    return -sum(n / len(value) * math.log2(n / len(value)) for n in counts.values())


# Code, not a value: a call, an index, a dotted name (serializers.CharField(...), settings.X) or a plain web address.
CODE_LIKE = re.compile(r"[()\[\]{}]|^[A-Za-z_]\w*\.[A-Za-z_]|^https?://[^@]*$")

# Test files hold made-up passwords on purpose: the generic rule skips them (the exact formats above do not).
TEST_FILES = ["*/tests/*", "*/test_*.py", "*conftest.py", "*.test.ts", "*.test.tsx", "*.spec.ts", "*/__tests__/*"]


def looks_random(value: str) -> bool:
    """A real secret mixes letters and digits (or symbols) and has high entropy; words, code and paths do not."""
    if len(value) < 16 or PLACEHOLDER.search(value) or CODE_LIKE.search(value):
        return False
    if re.fullmatch(r"[a-z]+(?:[-_.][a-z]+)*", value):  # plain words such as "current-password"
        return False
    classes = sum(bool(re.search(p, value)) for p in (r"[a-z]", r"[A-Z]", r"[0-9]", r"[^A-Za-z0-9]"))
    return classes >= 2 and _entropy(value) >= 3.5


def _match(patterns: list[str], path: str) -> bool:
    name = PurePosixPath(path).name
    return any(fnmatch.fnmatch(name, p) or fnmatch.fnmatch(path, p) for p in patterns)


def scan_text(path: str, text: str) -> list[tuple[str, int, str]]:
    """Findings as ``(path, line number, kind)``."""
    found = []
    is_test = _match(TEST_FILES, path)
    for number, line in enumerate(text.splitlines(), start=1):
        if IGNORE_MARK in line or len(line) > 5000:
            continue
        for kind, pattern in RULES:
            for m in pattern.finditer(line):
                value = m.group(1) if m.groups() else m.group(0)
                if kind == "value of a secret setting" and (is_test or not looks_random(value)):
                    continue
                if kind == "database address with password" and (
                    DB_PLACEHOLDER.match(value) or PLACEHOLDER.search(value) or _entropy(value) < 2.5
                ):
                    continue
                if kind == "JSON web token" and PLACEHOLDER.search(line):
                    continue
                found.append((path, number, kind))
                break
    return found


def scan_file(path: str, content: bytes) -> list[tuple[str, int, str]]:
    path = path.replace("\\", "/")
    if _match(FORBIDDEN_FILES, path) and not _match(ALLOWED_FILES, path):
        return [(path, 0, "secret file (should be in .gitignore, never committed)")]
    if _match(SKIP_CONTENT, path) or b"\0" in content[:8000]:
        return []
    return scan_text(path, content.decode("utf-8", errors="replace"))


def _git(*args: str) -> bytes:
    return subprocess.run(["git", *args], check=True, capture_output=True).stdout


def staged() -> list[tuple[str, bytes]]:
    names = _git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z").decode().split("\0")
    return [(n, _git("show", f":{n}")) for n in names if n]


def tracked() -> list[tuple[str, bytes]]:
    root = _git("rev-parse", "--show-toplevel").decode().strip()
    out = []
    for name in _git("ls-files", "-z").decode().split("\0"):
        if name:
            try:
                with open(f"{root}/{name}", "rb") as handle:
                    out.append((name, handle.read()))
            except OSError:
                continue
    return out


def main(argv: list[str]) -> int:
    if argv[:1] == ["--all"]:
        files = tracked()
    elif argv:
        files = []
        for name in argv:
            with open(name, "rb") as handle:
                files.append((name, handle.read()))
    else:
        files = staged()
    findings = [f for path, content in files for f in scan_file(path, content)]
    if not findings:
        return 0
    print("Secret check: this looks like a key, token or password. Nothing was committed.\n")
    for path, line, kind in findings:
        print(f"  {path}:{line}  {kind}" if line else f"  {path}  {kind}")
    print(
        "\nWhat to do:\n"
        "  - Move the value to an environment variable (Render, Vercel or your local .env) and remove it here.\n"
        "  - If a real key was already shared anywhere, change it at the provider: removing it is not enough.\n"
        f"  - If it is a harmless example or test value, add '{IGNORE_MARK}' in a comment on that line.\n"
    )
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
