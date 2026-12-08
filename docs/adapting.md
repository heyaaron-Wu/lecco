# Adapting Lecco to other devices

[English](#adapting-lecco-to-other-devices) · [简体中文](#简体中文)

Lecco v1.0.0 is validated on a specific hardware combination. Other devices are experimental until individually tested. See [Compatibility](compatibility.md). This guide describes a porting workflow, not a universal installer or a promise of support. Repository access and distribution remain subject to owner authorization. The maintainer prioritizes the reference setup and does not undertake individual hardware ports. For a copyable AI prompt, see [AI-assisted adaptation](AI-ADAPTATION.md).

## Choose your path

| Setup | Recommended starting point |
| --- | --- |
| Validated reference hardware | Build locally using your own profile; validate your artifact. |
| Other OpenWrt router, ordinary broadband | Assess the core first, without installing Cellular Bridge. Verify that absent optional services do not cause errors. |
| Other OpenWrt router with OpenClash | Assess the core, then validate the local OpenClash/Mihomo interfaces separately. |
| Other cellular modem or CPE | Assess the core; implement a device-specific adapter only after establishing its interfaces and permissions. |
| Non-OpenWrt firmware | No direct installation path is validated. Do not flash firmware solely to try Lecco. |

The core is marked architecture-independent in its Makefile and has no native binaries, but it depends on OpenWrt/LuCI services, package availability, network layout and access-control behavior. The current build profile assumes a private IPv4 gateway in a /24 deployment; do not bypass that assumption on an incompatible network. AArch64 alone is not sufficient for compatibility with Cellular Bridge.

## Source layout

| Path | Responsibility |
| --- | --- |
| `luci-app-lecco/htdocs/` | Dashboard, LuCI views and browser preferences |
| `luci-app-lecco/root/www/cgi-bin/` | Fixed dashboard routes and request entry points |
| `luci-app-lecco/root/usr/share/ucode/lecco/` | Access checks, data projection and traffic accounting |
| `luci-app-lecco/root/usr/share/lecco/` | Local Lua adapters for OpenClash/Mihomo and the communication case |
| `bridge/` | Separate Soyealink Cellular Bridge and its tests |
| `tools/`, `tests/` | Local profile materialization, packaging and offline checks |

Review the [deployment assumptions](deployment-assumptions.md) before changing any routes, access checks or adapters.

## 1. Read-only inventory

Run on your own authorized OpenWrt router, not on a cellular accessory:

```sh
ubus call system board
uname -m
cat /etc/openwrt_release
command -v opkg
command -v apk
```

On an opkg-based system, you can check the declared core dependencies without installing anything:

```sh
for p in luci-base rpcd-mod-ucode ucode-mod-ubus ucode-mod-fs lua luci-lib-nixio luci-lib-jsonc; do
  opkg status "$p" | grep -E '^(Package|Version|Status):'
done
```

These are manual examples, not an automated compatibility checker. Missing commands or packages do not establish compatibility; inspect the target package system independently. Do not share unfiltered command output. Record model, target, firmware, package availability, available RAM/storage and the intended optional integrations; omit addresses, serials, credentials and other identifiers.

## 2. Isolated build and validation

Follow [Build & test](BUILD.md) using a local profile outside Git. The public snapshot requires only `routerIPv4` and ignores legacy `rechargeUrl` values. Keep both the materialized tree and its IPK private because they contain your configured LAN address.

Test on an isolated target with exact recovery material. Start with read-only status, LAN devices, traffic and diagnostics; verify permission boundaries, resource use and missing-service behavior. Only then test supported control operations with explicit authorization. Do not install the reference Bridge on arbitrary hardware. A passing build on a different CPU is not a production compatibility claim.

## 3. Cellular adapter development

Identify the actual modem interface and platform first: an existing documented local API, ModemManager, QMI, MBIM or an authorized AT interface may be a starting point. These are potential adaptation directions, not implemented providers.

Inspect the existing integration in `luci-app-lecco/root/usr/share/ucode/lecco/cellular-bridge.uc`, `cellular.uc`, the browser-side cellular modules and `bridge/`. Treat them as existing source, not a stable third-party plugin SDK.

Start with read-only telemetry and synthetic fixtures. Map only supported fields, preserve unknown/stale/error states, and validate timeouts, recovery, privacy and capability boundaries. Manual AT or other writes require separate device-specific safety tests and authorization. Never infer modem support from CPU architecture or SIM type.

## 4. Record compatibility

A report should contain the hardware model (and revision if known), OpenWrt release, CPU/target, Lecco commit or artifact hash, package manager, enabled integrations, test scope, observed failures and recovery outcome. Use synthetic or redacted evidence. Unknown remains untested; do not label a device supported just because installation succeeded.

## Personal shortcuts

The stable `v1.0.0` package has a fixed external recharge shortcut. The public snapshot starts without it and preserves existing custom shortcuts, including order and visibility, on the same browser origin. To retain the legacy portal, copy its address locally from the old page or old local profile and add it in **Settings → Shortcuts** on the original HTTPS origin. Use an HTTP(S) URL without credentials or query parameters. Keep the URL and any preference export containing it private. If the protocol or host changes, use the existing display-preference export and import preview before clearing old browser data.

## 简体中文

Lecco v1.0.0 仅在特定参考硬件组合通过生产验收。其他设备均需独立测试，详见[兼容性](compatibility.md#简体中文)。本页是适配流程，不是通用安装器，也不代表支持承诺。访问仓库及分发仍须获得所有者授权。作者优先维护参考环境，不承担逐台设备适配。可直接复制的 AI 提示词见 [AI 辅助适配](AI-ADAPTATION.md#简体中文)。

### 选择适配路径

| 环境 | 建议 |
| --- | --- |
| 已验证参考设备 | 使用自己的本地配置构建，独立验收产物。 |
| 其他 OpenWrt 路由器、普通宽带 | 先评估核心，不安装 Cellular Bridge，验证缺少可选服务时的行为。 |
| 其他 OpenWrt 路由器、有 OpenClash | 先验证核心，再独立验证 OpenClash/Mihomo 接口。 |
| 其他蜂窝设备 | 先验证核心，再依据真实接口与权限开发专用适配。 |
| 非 OpenWrt 固件 | 暂无直接安装验证，不建议仅为试用 Lecco 而刷机。 |

核心 Makefile 标记为架构无关，且没有原生二进制，但仍依赖 OpenWrt/LuCI 服务、软件包、网络布局与访问控制。现有部署脚本假设私有 IPv4 网关位于 /24 网络，不要绕过这一限制。AArch64 架构也不等于兼容现有 Bridge。

源码结构见上方表格。涉及路由、访问校验或专用适配器时，先核对[部署假设](deployment-assumptions.md)。

### 1. 只读环境检查

在自己有权限的 OpenWrt 路由器上执行上方英文部分的只读命令，确认型号、架构、系统版本、包管理器和依赖。另行记录可用内存、存储及需要的可选模块。

这只是人工检查示例，不是自动兼容性判定工具。缺少命令或软件包不能视作兼容。提交反馈前必须脱敏，不分享地址、序列号、凭据或其他标识。

### 2. 隔离构建与测试

按照[构建文档](BUILD.md)使用仓库之外的本地配置。公开源码仅需 `routerIPv4`，旧配置的 `rechargeUrl` 会被忽略。实例化目录和 IPK 含本地网络绑定，应随个人部署资料保管。

在隔离目标上保留精确回退材料，先检查只读系统状态、联网设备、流量和诊断，再检查权限、资源消耗和缺少服务的行为。只有明确授权后才测试适用的管理操作。不要在未知蜂窝设备安装现有专用 Bridge。

### 3. 蜂窝设备适配开发

先识别真实平台及接口。设备的本地 API、ModemManager、QMI、MBIM 或受授权的 AT 接口均为可能方向，并非当前已经实现的通用驱动。

参考现有 `cellular-bridge.uc`、`cellular.uc`、前端蜂窝模块及 `bridge/` 源码；它们不是已冻结的第三方插件 SDK。

优先实现只读遥测，使用合成样本验证字段映射、未知与过期状态、异常恢复、隐私及权限边界。手动 AT 与其他写操作需要独立的设备安全测试及授权，不能仅凭 CPU 或 SIM 类型推断支持。

### 4. 兼容性反馈

记录型号及硬件修订、OpenWrt 版本、CPU/target、Lecco 提交或产物摘要、包管理器、启用模块、测试范围、失败情况和恢复结果。证据必须脱敏，安装成功不等于完整兼容。

### 个人快捷入口

稳定版 `v1.0.0` 仍有固定外部充值入口。公开源码默认没有，原浏览器同源存储中的自定义入口、顺序和显隐照常保留。需要保留旧门户时，从旧页面或本地配置复制地址，在原 HTTPS 入口的「设置 → 快捷入口」手动添加。使用不含账号密码和查询参数的 HTTP(S) 地址，网址和含该网址的偏好导出均留在本地。更换协议或主机时，先使用已有的显示偏好导出与导入预览，再处理旧浏览器数据。
