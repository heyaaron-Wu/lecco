import importlib.util
from pathlib import Path
import sys
import unittest

TOOL = Path(__file__).resolve().parents[1] / "tools/classify-upgrade.py"
spec = importlib.util.spec_from_file_location("classify_upgrade", TOOL)
upgrade = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = upgrade
spec.loader.exec_module(upgrade)


class UpgradeLevels(unittest.TestCase):
    def package(self, digest, version="0.5.0-12.51", payload=None, controls=None):
        return upgrade.Package(digest, version, controls or {}, payload or {})

    def test_identical_binary_has_no_update(self):
        package = self.package("same")
        self.assertEqual(upgrade.update_plan(package, package, False)["status"], "NO_UPDATE")

    def test_same_version_with_different_bytes_rejected(self):
        with self.assertRaises(ValueError):
            upgrade.update_plan(self.package("different"), self.package("same"), False)

    def test_bridge_only_does_not_authorize_a_lecco_install(self):
        current = self.package("same")
        result = upgrade.update_plan(current, current, True)
        self.assertEqual(result["level"], "L3")
        self.assertEqual(result["leccoInstallCountMax"], 0)
        self.assertTrue(result["bridgeExactBinaryDigestsRequired"])

    def test_styles_only_l1(self):
        old = self.package("old", "0.5.0-12.50")
        css = self.package("new", payload={"www/lecco/style.css": {"mode": 0o644, "data": b"body{}"}})
        result = upgrade.update_plan(old, css, False)
        self.assertEqual(result["level"], "L1")
        self.assertEqual(result["exactRestoreSHA256"], "old")
        self.assertEqual(result["automaticActions"], 0)

    def test_script_l2(self):
        old = self.package("old", "0.5.0-12.50")
        ui = self.package("new", payload={"www/lecco/tools.js": {"mode": 0o644, "data": b"alert(1)"}})
        self.assertEqual(upgrade.update_plan(old, ui, False)["level"], "L2")

    def test_control_or_permission_or_bridge_is_l3(self):
        old = self.package("old", "0.5.0-12.50")
        for name in ("usr/share/rpcd/acl.d/proxy.json", "usr/share/ucode/lecco/usage-ledger.uc",
                     "www/cgi-bin/lecco-mihomo", "usr/share/ucode/lecco/maintenance-backup.uc"):
            candidate = self.package("new", payload={name: {"mode": 0o644, "data": b"test"}})
            self.assertEqual(upgrade.update_plan(old, candidate, False)["level"], "L3")
        self.assertEqual(upgrade.update_plan(old, self.package("new"), True)["level"], "L3")
        self.assertEqual(upgrade.update_plan(old, self.package("new", controls={"postinst": b"change"}), False)["level"], "L3")


if __name__ == "__main__":
    unittest.main()

