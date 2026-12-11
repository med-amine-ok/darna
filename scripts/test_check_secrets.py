import runpy
import unittest
from pathlib import Path

scanner = runpy.run_path(str(Path(__file__).with_name("check-secrets.py")))
_secret_file_kind = scanner["_secret_file_kind"]
scan_text = scanner["scan_text"]


class SecretScanTests(unittest.TestCase):
    def test_detects_common_secret_values_without_printing_them(self):
        secret = "not-a-real-api-secret-1234"  # secret-scan: ignore
        api_key = "api_" + "key"
        findings = scan_text(f'{api_key} = "{secret}"')

        self.assertEqual(findings, [(1, "api_key")])
        self.assertNotIn(secret, str(findings))

    def test_detects_database_urls_and_private_keys(self):
        findings = scan_text(
            "DATABASE_URL=postgresql://user:" + "example-pass" + "@db.example/app\n"
            "-----BEGIN PRIVATE KEY-----"  # secret-scan: ignore
        )

        self.assertEqual(
            findings,
            [(1, "database URL"), (2, "private key")],
        )

    def test_ignores_placeholders_and_explicitly_ignored_lines(self):
        findings = scan_text(
            'PASSWORD = "change-me"\n'
            'TOKEN="sensitive-looking-value" # secret-scan: ignore'
        )

        self.assertEqual(findings, [])

    def test_flags_secret_files_but_allows_env_examples(self):
        self.assertEqual(_secret_file_kind("backend/.env"), "secret file")
        self.assertEqual(_secret_file_kind("keys/private.key"), "secret file")
        self.assertIsNone(_secret_file_kind("backend/.env.example"))
        self.assertEqual(_secret_file_kind("config/secrets/service.json"), "secret file")


if __name__ == "__main__":
    unittest.main()
