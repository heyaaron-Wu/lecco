"""Instance a deployment profile in a fresh local build tree."""
from argparse import ArgumentParser
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path
from shutil import copy2, copytree
import json

ROOT = Path(__file__).resolve().parents[1]
PRIVATE_NETS = [IPv4Network(v) for v in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]
TARGETS = (
    "htdocs/lecco/access-mode.js",
    "root/usr/share/ucode/lecco/gateway.uc",
    "root/usr/share/ucode/lecco/proxy-control.uc",
)


def replacements(profile):
    if not isinstance(profile, dict) or not isinstance(profile.get("routerIPv4"), str) or set(profile) - {"routerIPv4", "rechargeUrl"}:
        raise ValueError("Expected a routerIPv4 string and no unknown deployment fields")
    address = IPv4Address(profile["routerIPv4"])
    if not any(address in network for network in PRIVATE_NETS) or address.packed[-1] in (0, 255):
        raise ValueError("Expected a private gateway address in the site's /24")
    # Older local profiles may retain rechargeUrl. Only the gateway enters the
    # build, even when that deprecated field contains a private or invalid URL.
    scope = rb"\.".join(str(address).encode().split(b".")[:3]) + rb"\."
    return (
        (b"192.0.2.1", str(address).encode()),
        (rb"192\.0\.2\.", scope),
    )


def materialize(body, mapping):
    for source, target in mapping:
        body = body.replace(source, target)
    return body


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("profile", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    profile, dest = args.profile.resolve(), args.destination.resolve()
    if ROOT in profile.parents or ROOT in dest.parents or dest == ROOT:
        parser.error("Keep the private profile and build tree outside this repository")
    try:
        mapping = replacements(json.loads(profile.read_text(encoding="utf-8")))
    except (ValueError, OSError):
        parser.error("The local profile must contain a valid private routerIPv4 for the site's /24")
    dest.mkdir()
    copytree(ROOT / "luci-app-lecco", dest / "luci-app-lecco")
    (dest / "tools").mkdir()
    copy2(ROOT / "tools" / "build-ipk.py", dest / "tools")
    for relative in TARGETS:
        path = dest / "luci-app-lecco" / relative
        path.write_bytes(materialize(path.read_bytes(), mapping))


if __name__ == "__main__":
    main()
