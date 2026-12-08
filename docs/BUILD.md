# Build and test

[English](#build-and-test) · [简体中文](#简体中文)

## OpenWrt package

Keep a private local profile outside the repository. Only `routerIPv4` is required. A legacy `rechargeUrl` value is ignored. Add optional links in Settings → Shortcuts.

```json
{
  "routerIPv4": "192.168.100.1"
}
```

```sh
python tools/materialize-profile.py /path/to/lecco.private.json /path/to/new-build-tree
python /path/to/new-build-tree/tools/build-ipk.py
```

The packaging script uses Python's standard library to create an opkg-compatible IPK. The engineering version comes from the Makefile. The public snapshot contains no production IPK. New builds from the example source require independent acceptance and must not reuse that artifact's checksum or acceptance results.

## Cellular Bridge

Run `python bridge/build-130.py /path/to/bridge-build-inputs` with a separate local build-input directory. Its `test-runtime/` directory must contain the pinned Zig 0.14.1 Windows toolchain, upstream package indexes and external Ubuntu Bionic build inputs. Place the AArch64 D-Bus headers under `usb-http/sdk/usr/include/dbus-1.0` and `usb-http/sdk/usr/lib/aarch64-linux-gnu/dbus-1.0/include`, and the matching library at `usb-http/sdk/libdbus-1.so.3`. The build entry point validates external archives, checks the shared library against the archive contents, and reports the ELF ABI and direct dependencies. Recorded input checksums are in [bridge-1.3.1-build-inputs.json](../bridge/BUILD-INPUTS.json).

## Tests

```sh
node --test tests/*.test.mjs
python -m unittest discover -s tests -p 'test_*.py'
```

Node tests use synthetic data. Set `LECCO_PREFERENCE_BASELINE` to a local historical source tree for additional cross-version preference replay; default CI reports skipped tests. Run targeted browser tests with `node tests/focused-browser.mjs`; set `LECCO_TEST_CHROME` to choose a Chromium executable. Virtual-machine test sources can be reused, but require an isolated boot environment with an accepted base image. Acceptance runners containing production addresses, accounts, logs or local resource paths remain in restricted local storage. Repository CI runs offline Node and Python tests.

## 简体中文

### OpenWrt 软件包

构建使用仓库外的本地 JSON，仅需 `routerIPv4`。旧配置中的 `rechargeUrl` 将被忽略，外部入口可在「设置 → 快捷入口」添加。下方为合成示例。

```json
{
  "routerIPv4": "192.168.100.1"
}
```

```sh
python tools/materialize-profile.py /path/to/lecco.private.json /path/to/new-build-tree
python /path/to/new-build-tree/tools/build-ipk.py
```

打包脚本使用 Python 标准库，生成 opkg 兼容的 IPK。包的工程版本来自 Makefile。首个发行继续使用原生产验收的 IPK；从示例源码生成的其他构建须重新验收，不能沿用该发行的摘要或验收结论。

### Cellular Bridge

`python bridge/build-130.py /path/to/bridge-build-inputs` 使用独立本地构建输入目录。目录下的 `test-runtime/` 应含锁定的 Zig 0.14.1 Windows 工具链、上游包索引和外部 Ubuntu Bionic 构建输入。AArch64 D-Bus 头文件放在 `usb-http/sdk/usr/include/dbus-1.0` 与 `usb-http/sdk/usr/lib/aarch64-linux-gnu/dbus-1.0/include`，匹配的库放在 `usb-http/sdk/libdbus-1.so.3`。构建入口会校验外部归档，核对共享库与归档实际内容，并输出 ELF ABI 与直接依赖信息。已使用的构建输入摘要见 [Bridge 构建输入](../bridge/BUILD-INPUTS.json)。

### 测试

```sh
node --test tests/*.test.mjs
python -m unittest discover -s tests -p 'test_*.py'
```

Node 测试使用合成数据。通过 `LECCO_PREFERENCE_BASELINE` 可提供本地历史源码，执行额外的跨版本偏好回放，默认 CI 会明确列出跳过项。定向浏览器测试运行 `node tests/focused-browser.mjs`，可通过 `LECCO_TEST_CHROME` 指定 Chromium 可执行文件。虚拟机测试源可复用，依赖具有已验收基础镜像的隔离启动环境。带生产地址、账户、日志或资源路径的验收执行器留在本地受限资料区。本仓库的 CI 仅运行离线测试与发行元数据校验。
