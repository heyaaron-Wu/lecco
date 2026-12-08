"""Classify exact, locally verified Lecco packages. This tool never contacts a device."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
import json
from pathlib import PurePosixPath, Path
import re
import tarfile

PACKAGE = "luci-app-lecco"
MAX_ARCHIVE = 8 * 1024 * 1024
MAX_FILES = 512
META = {"Package", "Version", "Architecture", "Installed-Size"}
PROTECTED = (
    "/rpcd/", "/luci/", "/auth.", "/gateway.", "/control.", "/control-lock.",
    "/proxy-control.", "/proxy-exec.", "/mihomo.lua", "manual-at", "cellular-bridge.",
    "/etc/init.d/", "usage-ledger.", "usage-continuity.", "maintenance-restore.",
    "maintenance-backup.", "precision-store.",
)
STYLES = (".css", ".svg", ".woff", ".woff2")


@dataclass(frozen=True)
class Package:
    digest: str
    version: str
    controls: dict
    payload: dict


def files(raw: bytes) -> dict:
    result = {}
    with tarfile.open(fileobj=BytesIO(raw), mode="r:gz") as archive:
        total = 0
        for member in archive:
            name = member.name.removeprefix("./").rstrip("/")
            path = PurePosixPath(name)
            if not path.parts or path.is_absolute() or ".." in path.parts or "\\" in name:
                raise ValueError("Invalid archive path")
            if member.isdir():
                continue
            total += member.size
            if not member.isfile() or str(path) in result or len(result) >= MAX_FILES or total > MAX_ARCHIVE:
                raise ValueError("Unexpected package archive entry")
            result[str(path)] = {"mode": member.mode, "data": archive.extractfile(member).read()}
    return result


def identify(path: Path) -> Package:
    if not path.is_file() or path.is_symlink() or path.stat().st_size > MAX_ARCHIVE:
        raise ValueError("Expected a bounded local IPK file")
    raw = path.read_bytes()
    outer = files(raw)
    if set(outer) != {"debian-binary", "control.tar.gz", "data.tar.gz"} or outer["debian-binary"]["data"] != b"2.0\n":
        raise ValueError("Unexpected IPK envelope")
    controls = files(outer["control.tar.gz"]["data"])
    if set(controls) != {"control", "postinst", "prerm", "postrm"}:
        raise ValueError("Unexpected IPK control files")
    lines = controls["control"]["data"].decode("utf-8").splitlines()
    fields = {}
    for line in lines:
        if not line or line[0].isspace():
            continue
        key, sep, value = line.partition(":")
        if not sep or key in fields:
            raise ValueError("Invalid control fields")
        fields[key] = value.strip()
    if not META <= set(fields) or fields["Package"] != PACKAGE or fields["Architecture"] != "all":
        raise ValueError("Unexpected package identity")
    version = fields["Version"]
    if not re.fullmatch(r"0\.5\.0-12\.[0-9]+", version):
        raise ValueError("Unexpected release identifier")
    controls["control"]["data"] = "\n".join(
        line for line in lines if line.partition(":")[0] not in {"Version", "Installed-Size"}
    ).encode()
    payload = files(outer["data.tar.gz"]["data"])
    for name, entry in payload.items():
        if name == "www/lecco/index.html":
            marker = f'<small data-lecco-version>{version}</small>'.encode("ascii")
            if entry["data"].count(marker) != 1:
                raise ValueError("Package and page versions differ")
            entry["data"] = entry["data"].replace(marker, b'<small data-lecco-version>@LECCO_VERSION@</small>')
    return Package(sha256(raw).hexdigest(), version, controls, payload)


def update_plan(previous: Package, candidate: Package, bridge_changed: bool) -> dict:
    same_lecco = previous.digest == candidate.digest
    if same_lecco and not bridge_changed:
        return {"status": "NO_UPDATE", "changed": [], "automaticActions": 0}
    if not same_lecco and previous.version == candidate.version:
        raise ValueError("Different IPK bytes for the same frozen version")
    changed = sorted(
        name for name in previous.payload.keys() | candidate.payload.keys()
        if previous.payload.get(name) != candidate.payload.get(name)
    )
    critical = [
        name for name in changed
        if any(part in "/" + name for part in PROTECTED) or name.startswith("www/cgi-bin/")
    ]
    control_changed = previous.controls != candidate.controls
    browser_style_only = all(
        name.startswith("www/lecco/") and name.endswith(STYLES) and name in candidate.payload
        and candidate.payload[name]["mode"] == 0o644 for name in changed
    )
    level = "L3" if bridge_changed or critical or control_changed else "L1" if browser_style_only else "L2"
    gates = {
        "L1": ["启动与载荷冒烟", "现有 HTTPS 和核心只读入口", "配置与关键数据读回"],
        "L2": ["L1 全部", "按差异复验受影响功能", "受影响时使用同条件性能或原生投影对照"],
        "L3": ["L2 全部", "受影响权限、持久化与恢复专项", "双端有变更时分阶段"],
    }
    return {
        "status": "CLASSIFIED", "level": level, "candidate": candidate.version,
        "leccoInstallCountMax": 0 if same_lecco else 1,
        "candidateSHA256": candidate.digest, "exactRestore": previous.version,
        "exactRestoreSHA256": previous.digest, "changed": changed, "criticalPaths": critical,
        "bridgeChangeDeclared": bridge_changed, "controlChanged": control_changed,
        "bridgeExactBinaryDigestsRequired": bridge_changed,
        "beforeInstall": [
            "候选绑定的开发门禁证据", "设备身份与当前版本", "即时备份与恢复读回",
            "受保护配置基线", "精确 SHA-256 绑定的单次授权",
        ],
        "productionChecks": gates[level],
        "rollback": "仅确认关键产品故障、配置或数据破坏时执行；证据不足保留 PARTIAL 或 HUMAN_REQUIRED",
        "automaticActions": 0,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--bridge-changed", action="store_true")
    parser.add_argument("--bridge-previous", type=Path)
    parser.add_argument("--bridge-candidate", type=Path)
    args = parser.parse_args()
    if bool(args.bridge_previous) != bool(args.bridge_candidate):
        parser.error("Both exact Bridge binaries are required when supplying either one.")
    bridge = None
    if args.bridge_previous:
        digests = []
        for file in (args.bridge_previous, args.bridge_candidate):
            if not file.is_file() or file.is_symlink() or file.stat().st_size > MAX_ARCHIVE:
                raise ValueError("Expected a bounded local Bridge binary")
            digests.append(sha256(file.read_bytes()).hexdigest())
        bridge = {"exactRestoreSHA256": digests[0], "candidateSHA256": digests[1]}
    changed = args.bridge_changed or bool(bridge and bridge["exactRestoreSHA256"] != bridge["candidateSHA256"])
    plan = update_plan(identify(args.previous), identify(args.candidate), changed)
    if bridge:
        plan["bridge"] = bridge
        plan["bridgeExactBinaryDigestsRequired"] = False
    print(json.dumps(plan, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

