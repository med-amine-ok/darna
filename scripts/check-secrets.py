#!/usr/bin/env python3
"""Check staged or tracked files for likely secrets."""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath


SECRET_FILES = (
    re.compile(r"^\.env(?:\..+)?$", re.IGNORECASE),
    re.compile(r".+\.(?:pem|key|p12|pfx|crt|sqlite3?|db)$", re.IGNORECASE),
    re.compile(r"^(?:credentials|service-account.*)\.json$", re.IGNORECASE),
)
ASSIGNMENT = re.compile(
    r"""(?ix)
    \b(password|passwd|secret|token|api[_-]?key|access[_-]?key)\b
    \s*[:=]\s*
    (["'])([^"'\n]{16,}?)\2
    """
)
DATABASE_URL = re.compile(
    r"(?i)\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?)://[^:/\s]+:"
    r"([^@\s/]+)@"
)
PRIVATE_KEY = re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")
AWS_ACCESS_KEY = re.compile(r"\bAKIA[0-9A-Z]{16}\b")
GITHUB_TOKEN = re.compile(
    r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b"
)
PLACEHOLDER = re.compile(
    r"(?i)^(?:|none|null|false|true|password|changeme|change-me|"
    r"pass|user|username|example|dummy|test|your[-_].*|<.*>|\{.*\}|"
    r"\$\{.*\}|os\.getenv\(.*\)|(?:test|wrong|nope|profile)[-_].*)$"
)


def _secret_file_kind(path: str) -> str | None:
    normalized = PurePosixPath(path.replace("\\", "/"))
    name = normalized.name
    if any(part.lower() == "secrets" for part in normalized.parts):
        return "secret file"
    if name.lower() == ".env.example":
        return None
    if any(pattern.fullmatch(name) for pattern in SECRET_FILES):
        return "secret file"
    return None


def scan_text(text: str) -> list[tuple[int, str]]:
    findings: list[tuple[int, str]] = []
    for line_number, line in enumerate(text.splitlines(), start=1):
        if "secret-scan: ignore" in line:
            continue
        patterns = (
            (PRIVATE_KEY, "private key"),
            (AWS_ACCESS_KEY, "AWS access key"),
            (GITHUB_TOKEN, "GitHub token"),
        )
        matched_kind = next(
            (kind for pattern, kind in patterns if pattern.search(line)),
            None,
        )
        if matched_kind:
            findings.append((line_number, matched_kind))
            continue

        match = DATABASE_URL.search(line)
        if (
            match
            and len(match.group(1)) >= 8
            and not PLACEHOLDER.fullmatch(match.group(1))
        ):
            findings.append((line_number, "database URL"))
            continue

        match = ASSIGNMENT.search(line)
        if match and not PLACEHOLDER.fullmatch(match.group(3)):
            findings.append((line_number, match.group(1).lower()))
    return findings


def _git_output(root: Path, *args: str) -> bytes:
    return subprocess.check_output(["git", "-C", str(root), *args])


def _file_contents(root: Path, path: str, staged: bool) -> bytes | None:
    if staged:
        try:
            return _git_output(root, "show", f":{path}")
        except subprocess.CalledProcessError:
            return None
    file_path = root / path
    try:
        return file_path.read_bytes()
    except OSError:
        return None


def _paths(root: Path, all_files: bool) -> tuple[list[str], bool]:
    args = ["ls-files", "-z"] if all_files else [
        "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"
    ]
    try:
        output = _git_output(root, *args)
    except (OSError, subprocess.CalledProcessError) as error:
        print(f"Secret check: could not list Git files ({error}).", file=sys.stderr)
        return [], False
    paths = [
        path.decode("utf-8", errors="surrogateescape")
        for path in output.split(b"\0")
        if path
    ]
    return paths, True


def check(root: Path, all_files: bool) -> list[tuple[str, int, str]]:
    paths, listed = _paths(root, all_files)
    if not listed:
        return [("", 0, "Git error")]
    findings: list[tuple[str, int, str]] = []
    for path in paths:
        file_kind = _secret_file_kind(path)
        if file_kind:
            findings.append((path, 1, file_kind))
            continue
        contents = _file_contents(root, path, staged=not all_files)
        if contents is None:
            continue
        try:
            text = contents.decode("utf-8")
        except UnicodeDecodeError:
            continue
        findings.extend((path, line, kind) for line, kind in scan_text(text))
    return findings


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--all",
        action="store_true",
        help="scan every tracked file instead of only staged files",
    )
    args = parser.parse_args()
    try:
        root = Path(
            _git_output(Path.cwd(), "rev-parse", "--show-toplevel").decode().strip()
        )
    except (OSError, subprocess.CalledProcessError) as error:
        print(f"Secret check: could not find the Git repository ({error}).", file=sys.stderr)
        return 2

    findings = check(root, all_files=args.all)
    if findings:
        for path, line, kind in findings:
            location = f"{path}:{line}" if path else "repository"
            print(f"Secret check: {location}: possible {kind}")
        return 1
    print("Secret check: no likely secrets found.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
