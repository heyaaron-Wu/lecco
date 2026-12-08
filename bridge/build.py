"""Cross-build from hash-verified toolchain and matching Ubuntu Bionic libdbus."""

from hashlib import sha256
from io import BytesIO
import lzma
import os
from pathlib import Path
import struct
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parent
WORK = ROOT / "test-runtime"
ZIG = WORK / "zig-x86_64-windows-0.14.1/zig.exe"
ZIG_SHA = "554f5378228923ffd558eac35e21af020c73789d87afeabf4bfd16f2e6feed2c"


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def archive(path):
    """Open the data archive from the pinned Ubuntu packages."""
    with path.open("rb") as handle:
        if handle.read(8) != b"!<arch>\n":
            raise ValueError(path.name)
        while header := handle.read(60):
            name, size = header[:16].strip().rstrip(b"/"), int(header[48:58])
            if name.startswith(b"data.tar"):
                return tarfile.open(fileobj=BytesIO(handle.read(size)), mode="r:*")
            handle.seek(size + (size % 2), os.SEEK_CUR)
    raise ValueError("No data archive")


def deps():
    text = lzma.decompress((WORK / "bionic-updates-Packages.xz").read_bytes()).decode()
    names = {"libdbus-1-dev": "dbus-dev.deb", "libdbus-1-3": "dbus-lib.deb", "dbus": "dbus.deb"}
    checksums = {}
    for paragraph in text.split("\n\n"):
        data = dict(line.split(": ", 1) for line in paragraph.splitlines() if ": " in line and not line.startswith(" "))
        if data.get("Package") in names and data.get("Version") == "1.12.2-1ubuntu1.4":
            checksums[names[data["Package"]]] = data["SHA256"]
    assert set(checksums) == set(names.values()), checksums
    checksums["bionic.tar.gz"] = next(
        line.split()[0] for line in (WORK / "bionic-SHA256SUMS").read_text().splitlines() if "base-arm64" in line
    )
    checksums["zig.zip"] = ZIG_SHA
    for name, expected in checksums.items():
        assert digest(WORK / name) == expected, name
    return checksums


def inspect_elf(path):
    data = path.read_bytes()
    assert data[:6] == b"\x7fELF\x02\x01"
    machine = struct.unpack_from("<H", data, 18)[0]
    phoff, shoff = struct.unpack_from("<QQ", data, 32)
    phsize, phnum, shsize, shnum, _ = struct.unpack_from("<HHHHH", data, 54)
    header = [struct.unpack_from("<IIQQQQIIQQ", data, shoff + i*shsize) for i in range(shnum)]
    def zero(address):
        return data[address:data.index(b"\0", address)].decode("ascii")
    loader = None
    for i in range(phnum):
        entry = struct.unpack_from("<IIQQQQQQ", data, phoff + i*phsize)
        if entry[0] == 3:
            loader = zero(entry[2])
    deps, versions, search_path = [], {}, []
    for _, kind, _, _, start, size, link, _, _, _ in header:
        if kind == 6:
            strings = header[link][4]
            for off in range(start, start+size, 16):
                tag, address = struct.unpack_from("<QQ", data, off)
                if tag == 1:
                    deps.append(zero(strings+address))
                elif tag in (15, 29):
                    search_path.append(zero(strings+address))
        if kind == 0x6ffffffe:
            strings = header[link][4]
            pos = start
            while True:
                _, count, library, aux, following = struct.unpack_from("<HHIII", data, pos)
                ver_pos = pos + aux
                result = []
                for _ in range(count):
                    _, _, _, name, nxt = struct.unpack_from("<IHHII", data, ver_pos)
                    result.append(zero(strings+name))
                    ver_pos += nxt
                versions[zero(strings+library)] = sorted(result)
                if not following:
                    break
                pos += following
    return {"elfMachine":machine, "interpreter":loader, "needed":deps,
            "symbolVersions":versions, "embeddedLibrarySearchPath":search_path}


def cc(sources, output, include, library=None, fixture_flags=()):
    argv = [str(ZIG), "cc", "-target", "aarch64-linux-gnu.2.27", "-mcpu=generic",
            "-std=c11", "-D_POSIX_C_SOURCE=200809L", "-D_FORTIFY_SOURCE=2",
            "-Os", "-fPIE", "-pie", "-fstack-protector-strong",
            "-Wall", "-Wextra", "-Werror", "-Wl,-z,relro,-z,now", "-s",
            "-I", str(include/"usr/include/dbus-1.0"),
            "-I", str(include/"usr/lib/aarch64-linux-gnu/dbus-1.0/include"),
            *fixture_flags, *(str(path) for path in sources)]
    if library:
        argv.append(str(library))
    argv += ["-o", str(output)]
    env = {**os.environ, "ZIG_GLOBAL_CACHE_DIR":str(WORK/"zig-global"),
           "ZIG_LOCAL_CACHE_DIR":str(WORK/"zig-local")}
    subprocess.run(argv, cwd=WORK, env=env, check=True)

