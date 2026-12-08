# Cellular Bridge source notices

This directory contains Bridge source, build scripts and offline fixtures. The authorized Bridge source is MIT-licensed under the repository's [LICENSE](../LICENSE). No compiled Bridge executable, target libraries, compiler, or system image is included.

| External input | Version and role |
| --- | --- |
| Ubuntu libdbus packages | AArch64 D-Bus 1.12.2-1ubuntu1.4 supplies headers and the shared library. The library is available under GPL-2.0-or-later or AFL-2.1. The Ubuntu package's copyright file records the scope and individual file terms. [D-Bus licensing](https://dbus.freedesktop.org/doc/dbus-faq.html#licensing) · [Exact Ubuntu source package](https://launchpad.net/ubuntu/+source/dbus/1.12.2-1ubuntu1.4) |
| Zig | Zig 0.14.1 provides the cross compiler and target startup inputs. Zig's own license and its bundled third-party notices apply to their respective components. [Zig license](https://github.com/ziglang/zig/blob/0.14.1/LICENSE) |
| glibc | The build targets the GNU libc 2.27 ABI. GNU libc has LGPL-2.1-or-later terms and per-file exceptions. [glibc 2.27 license](https://github.com/bminor/glibc/blob/glibc-2.27/COPYING.LIB) |
| Ubuntu Bionic base | External isolation-test input. Its archive is pinned for reproducibility and is not bundled. |
| oFono and device firmware | External system services accessed through their interfaces. |

See [pinned input checksums](BUILD-INPUTS.json) and the [build instructions](../docs/BUILD.md). Any future redistribution of a compiled Bridge is a separate licensing decision based on the actual components in the shipped artifact.

获授权的 Bridge 源码采用仓库的 MIT 许可证。以上构建输入和目标系统依赖均未随包分发。本候选不附 Bridge 二进制，后续二进制分发需另行核对实际链接成分及其许可。
