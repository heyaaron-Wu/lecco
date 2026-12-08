# Getting started

[English](#getting-started) · [简体中文](#简体中文)

## Before you begin

- Start with the tested reference hardware: Xiaomi Mi Router 3G / OpenWrt 23.05.4. Other devices are unvalidated; check [compatibility](compatibility.md) before attempting adaptation.
- For untested hardware, follow the [adaptation guide](adapting.md) before installation.
- Keep an exact recovery package and a backup of your existing configuration.
- Use your own local deployment profile. Never commit real addresses, recharge URLs or credentials.

## Build and validate

1. Prepare the local profile described in [BUILD.md](BUILD.md). Keep it outside the repository.
2. Generate a separate build directory and create the IPK using the documented commands.
3. Verify the artifact checksum and run the documented offline tests. Validate the package in an isolated OpenWrt environment before considering production installation.
4. Deploy only an explicitly approved build with a recovery plan. See [Recovery](RECOVERY.md).
5. Open Lecco through the configured local LuCI entry. Read-only access and authenticated HTTPS management are separate. For manual AT operations, use an authorized HTTPS session.

Cellular Bridge is optional for the OpenWrt core and requires device-specific validation. Do not install it on an arbitrary modem or change APN or radio settings to force compatibility. The original production IPK is not a general-purpose download.

## 简体中文

### 开始之前

- 已通过测试的设备组合为小米路由器 3G / OpenWrt 23.05.4。其他设备尚未验证，尝试适配前先阅读[兼容性](compatibility.md#简体中文)。
- 未验证的硬件请先阅读[适配指南](adapting.md#简体中文)，不要直接安装专用 Bridge。
- 保留精确回退包与当前配置备份。
- 部署配置仅在本地保留，不提交真实地址、充值链接或凭据。

### 构建与验收

1. 按[构建文档](BUILD.md#简体中文)准备仓库之外的本地部署配置。
2. 生成独立的构建目录，并按文档打包 IPK。
3. 核对产物摘要、执行离线测试，并在隔离 OpenWrt 中验收。
4. 仅部署已明确批准且具备恢复方案的构建，参见[恢复指南](RECOVERY.md#简体中文)。
5. 通过配置好的本地 LuCI 入口使用 Lecco。只读访问与 HTTPS 管理授权分离，手动 AT 需要有效管理权限。

Cellular Bridge 是可选的独立设备适配器，需要单独核实设备能力。不要为强行兼容而改变 APN 或无线配置。已通过生产验收的 IPK 不作为通用安装包分发。
