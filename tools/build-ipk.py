"""Reproducible OpenWrt 23.05 opkg (tar.gz IPK) for architecture-independent assets.

No SDK/native compiler is needed: the payload contains web assets and interpreted router code.
The conventional LuCI Makefile is also supplied for builds inside the LuCI tree.
"""
import argparse
import gzip
import hashlib
import io
import json
import pathlib
import re
import tarfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'luci-app-lecco'
NAME = 'luci-app-lecco'
EPOCH = 1793491200

def package_version():
    makefile = (SOURCE / 'Makefile').read_text(encoding='utf-8')
    def part(field):
        values = re.findall(r'^' + field + r'\s*:=\s*([0-9]+(?:\.[0-9]+)+)\s*$', makefile, re.MULTILINE)
        if len(values) != 1:
            raise ValueError('Expected one version declaration: ' + field)
        return values[0]
    return f"{part('PKG_VERSION')}-{part('PKG_RELEASE')}"

def payload_bytes(path, name, version):
    data = path.read_bytes()
    if name == 'www/lecco/index.html':
        marker = b'@LECCO_VERSION@'
        if data.count(marker) != 1:
            raise ValueError('Lecco page requires one build version marker')
        data = data.replace(marker, version.encode('ascii'))
    return data

def archive(files, with_directories=False):
    output = io.BytesIO()
    with gzip.GzipFile(fileobj=output, mode='wb', mtime=EPOCH, filename='') as gz:
        with tarfile.open(fileobj=gz, mode='w', format=tarfile.GNU_FORMAT) as tar:
            if with_directories:
                directories = set()
                for name, _, _ in files:
                    parent = pathlib.PurePosixPath(name).parent
                    while str(parent) != '.':
                        directories.add('./' + parent.as_posix().lstrip('./'))
                        parent = parent.parent
                for name in sorted(directories):
                    item = tarfile.TarInfo(name + '/')
                    item.type, item.mode, item.mtime = tarfile.DIRTYPE, 0o755, EPOCH
                    item.uid = item.gid = 0
                    item.uname = item.gname = 'root'
                    tar.addfile(item)
            for name, content, mode in sorted(files):
                item = tarfile.TarInfo(name)
                item.size, item.mode, item.mtime = len(content), mode, EPOCH
                item.uid = item.gid = 0
                item.uname = item.gname = 'root'
                tar.addfile(item, io.BytesIO(content))
    return output.getvalue()

def build(version):
    for relative in ('htdocs/lecco/access-mode.js', 'root/usr/share/ucode/lecco/gateway.uc',
                     'root/usr/share/ucode/lecco/proxy-control.uc'):
        content = (SOURCE / relative).read_bytes()
        if b'192.0.2.1' in content or rb'192\.0\.2\.' in content:
            raise ValueError('Materialize the local deployment profile before packaging')
    configured = package_version()
    if version is not None and version != configured:
        raise ValueError('Requested version differs from the Makefile')
    version = configured
    executable = {
        'www/cgi-bin/lecco-data', 'www/cgi-bin/lecco-mihomo', 'www/cgi-bin/lecco-traffic',
        'www/cgi-bin/lecco-uplink-traffic', 'www/cgi-bin/lecco-cellular', 'www/cgi-bin/lecco-proxy-control',
        'www/cgi-bin/lecco-usage', 'etc/init.d/lecco-usage', 'etc/init.d/lecco-precision-quality',
    }
    prefixes = ('www/luci-static/resources/', 'usr/share/luci/menu.d/', 'usr/share/rpcd/acl.d/',
                'usr/share/rpcd/ucode/', 'usr/share/ucode/lecco/', 'usr/share/ucode/luci/',
                'www/lecco/', 'usr/share/lecco/')
    files = []
    for base, prefix in ((SOURCE / 'root', ''), (SOURCE / 'htdocs', 'www/')):
        for file in sorted(base.rglob('*')):
            if file.is_symlink():
                raise ValueError('Payload symlink rejected')
            if file.is_file():
                name = prefix + file.relative_to(base).as_posix()
                if name not in executable and not name.startswith(prefixes):
                    raise ValueError('Unexpected installation path: ' + name)
                if name.startswith('www/cgi-bin/') and not file.read_bytes().startswith(b'#!/usr/bin/ucode\n'):
                    raise ValueError('CGI shebang must be LF and exact ucode interpreter')
                files.append(('./' + name, payload_bytes(file, name, version), 0o755 if name in executable else 0o644))
    total = sum(len(data) for _, data, _ in files)
    control = f'''Package: {NAME}
Version: {version}
Architecture: all
Depends: luci-base, rpcd-mod-ucode, ucode-mod-ubus, ucode-mod-fs, lua, luci-lib-nixio, luci-lib-jsonc
Maintainer: Lecco
Section: luci
Priority: optional
License: MIT
Installed-Size: {total}
Description: Lecco Precision network workspace for OpenWrt 23.05 LuCI
SourceName: luci-app-lecco
\n'''.encode()
    # Like LuCI's standard package lifecycle, only its generated menu index is
    # invalidated. No rpcd/uhttpd/network restart or account/config changes.
    postrm = b'#!/bin/sh\n[ -n "$IPKG_INSTROOT" ] || rm -f /tmp/luci-indexcache /tmp/luci-indexcache.*.json\nexit 0\n'
    postinst = b"""#!/bin/sh
[ -z "$IPKG_INSTROOT" ] || exit 0
rm -f /tmp/luci-indexcache /tmp/luci-indexcache.*.json
/etc/init.d/lecco-usage enable || exit 1
/etc/init.d/lecco-usage start || exit 1
/etc/init.d/lecco-precision-quality enable || exit 1
/etc/init.d/lecco-precision-quality restart
"""
    prerm = b"""#!/bin/sh
[ -z "$IPKG_INSTROOT" ] || exit 0
/etc/init.d/lecco-precision-quality stop
/etc/init.d/lecco-precision-quality disable
/etc/init.d/lecco-usage stop
/etc/init.d/lecco-usage disable
"""
    inner = archive([('./control',control,0o644),('./postinst',postinst,0o755),
                     ('./prerm',prerm,0o755),('./postrm',postrm,0o755)])
    data = archive(files, with_directories=True)
    package = archive([('./debian-binary', b'2.0\n', 0o644), ('./control.tar.gz', inner, 0o644), ('./data.tar.gz', data, 0o644)])
    destination = ROOT / 'dist'
    destination.mkdir(parents=True, exist_ok=True)
    path = destination / f'{NAME}_{version}_all.ipk'
    path.write_bytes(package)
    manifest = {'schema': 'LECCO-G6-IPK-1', 'package': path.name, 'version': version, 'architecture': 'all',
                'targetCompatibility': 'OpenWrt 23.05.4 / ramips/mt7621 (JS and interpreted ucode; target runtime not yet tested)',
                'sha256': hashlib.sha256(package).hexdigest(), 'bytes': len(package),
                'payload': [{'file': name[2:], 'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest(), 'mode': oct(mode)} for name, content, mode in files]}
    path.with_suffix('.manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'path': str(path), 'sha256': manifest['sha256'], 'bytes': len(package), 'files': len(files)}))

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--version')
    build(parser.parse_args().version)
