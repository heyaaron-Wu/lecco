import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

ROOT=Path(__file__).resolve().parent
BASE=Path(sys.argv[1]).resolve()
sys.dont_write_bytecode=True
import build

build.WORK=BASE/'test-runtime'
build.ZIG=build.WORK/'zig-x86_64-windows-0.14.1/zig.exe'
inputs=build.deps()
sdk=BASE/'usb-http/sdk'
library=sdk/'libdbus-1.so.3'
with build.archive(BASE/'test-runtime/dbus-lib.deb') as archive:
    source=next(entry for entry in archive if entry.isfile() and 'libdbus-1.so.3.' in entry.name)
    assert library.read_bytes()==archive.extractfile(source).read()
sources=[ROOT/name for name in ('collector.c','thermal.c','manual-at.c','usb-http/bridge.c')]
folder=ROOT/'dist'
folder.mkdir(exist_ok=True)
output=folder/'lecco-cellular-bridge-1.3.1-terminal-aarch64'
with TemporaryDirectory(prefix='lecco-bridge-130-') as directory:
    build.WORK=Path(directory)
    build.cc(sources,output,sdk,library)
elf=build.inspect_elf(output)
assert elf['elfMachine']==183 and elf['interpreter']=='/lib/ld-linux-aarch64.so.1'
assert not elf['embeddedLibrarySearchPath'] and 'libdbus-1.so.3' in elf['needed']
for names in elf['symbolVersions'].values():
    assert all(not version.startswith('GLIBC_') or tuple(map(int,version[6:].split('.'))) <= (2,27) for version in names)
elf.update(version='1.3.1',sha256=build.digest(output),bytes=output.stat().st_size,inputs=inputs)
(folder/'BRIDGE-IDENTITY.json').write_text(json.dumps(elf,indent=2)+'\n',encoding='utf8')
print(json.dumps(elf))

