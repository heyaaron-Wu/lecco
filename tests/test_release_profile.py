import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
import gzip
import json
import subprocess
import sys
import tarfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "tools" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


profile = load("materialize-profile")


class PublicBuildProfile(unittest.TestCase):
    def test_profile_preserves_scope_shape_without_a_recharge_setting(self):
        mapping = profile.replacements({"routerIPv4": "192.168.100.42"})
        self.assertEqual(
            profile.materialize(rb"https://192.0.2.1/lecco/ ^192\.0\.2\.", mapping),
            rb"https://192.168.100.42/lecco/ ^192\.168\.100\.",
        )

    def test_legacy_recharge_setting_has_no_effect(self):
        current = {"routerIPv4": "192.168.100.42"}
        self.assertEqual(profile.replacements(current), profile.replacements({**current, "rechargeUrl": "legacy secret"}))

    def test_profile_rejects_nonlocal_gateway_and_extraneous_input(self):
        for address in ("198.51.100.1", "192.168.100.0", "192.168.100.255", "192.168.100.42/24"):
            with self.subTest(address=address), self.assertRaises(ValueError):
                profile.replacements({"routerIPv4": address})
        for fields in ({}, {"routerIPv4": 3232261152}, {"routerIPv4": "192.168.100.42", "password": "unused"}):
            with self.subTest(fields=fields), self.assertRaisesRegex(ValueError, "Expected a routerIPv4 string"):
                profile.replacements(fields)

    def test_local_package_does_not_embed_a_legacy_link_or_profile(self):
        legacy = "https://example.invalid/legacy-test-link?marker=must-not-be-packed"
        with TemporaryDirectory() as temporary:
            scratch = Path(temporary)
            source_profile, materialized = scratch / "private.json", scratch / "build"
            source_profile.write_text(json.dumps({"routerIPv4": "192.168.100.42", "rechargeUrl": legacy}), encoding="utf-8")
            subprocess.run([sys.executable, str(ROOT / "tools/materialize-profile.py"), str(source_profile), str(materialized)], check=True)
            self.assertFalse(any(materialized.rglob(source_profile.name)))
            built = subprocess.run([sys.executable, str(materialized / "tools/build-ipk.py")], check=True, capture_output=True, text=True)
            package = Path(json.loads(built.stdout)["path"])
            with tarfile.open(package, "r:gz") as ipk:
                inner = gzip.decompress(ipk.extractfile("./data.tar.gz").read())
            self.assertNotIn(legacy.encode(), inner)
            self.assertNotIn(b"lecco-local-recharge", inner)
            self.assertNotIn(b"icon-billing", inner)
            self.assertIn(b"https://192.168.100.42/lecco/", inner)
            self.assertIn(rb"^192\.168\.100\.", inner)
            old_gateway = ROOT / "luci-app-lecco/root/usr/share/ucode/lecco/gateway.uc"
            (materialized / old_gateway.relative_to(ROOT)).write_bytes(old_gateway.read_bytes())
            invalid = subprocess.run([sys.executable, str(materialized / "tools/build-ipk.py")], capture_output=True, text=True)
            self.assertNotEqual(invalid.returncode, 0)
            self.assertIn("Materialize the local deployment profile", invalid.stderr)


if __name__ == "__main__":
    unittest.main()
