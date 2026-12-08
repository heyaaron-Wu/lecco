# AI-assisted adaptation · AI 辅助适配

[English](#english) · [简体中文](#简体中文)

## English

Lecco is maintained for its [reference hardware](compatibility.md). Other configurations are not officially supported. If you have authorized access to the project, you may use an AI coding assistant to help adapt a separate local copy. AI-assisted adaptation is optional and does not grant a license, redistribution rights, device access or compatibility certification.

Before starting, read the [project positioning](PROJECT.md), [adaptation guide](adapting.md), [build instructions](BUILD.md) and [security policy](../SECURITY.md). Use an authorized local workspace. Do not send private source, real deployment information, raw logs, credentials or device identifiers to an external AI service without the necessary permission; prefer approved source access and synthetic/redacted evidence.

### Prompt to get started

```text
Help me independently adapt Lecco to my own authorized network environment.
Use the exact source commit/tag I provide. First read README.md,
docs/PROJECT.md, docs/compatibility.md, docs/adapting.md, docs/BUILD.md,
docs/RECOVERY.md and SECURITY.md.

1. Ask for or collect only the necessary read-only facts: router model,
   hardware revision, OpenWrt version/target, CPU, package manager, available
   resources, required modules, and actual modem interface if applicable.
   Do not expose personal data or infer missing hardware capabilities.
2. Identify the existing dependencies, fixed deployment assumptions, UI/RPC
   contracts and device-specific adapters. Propose the smallest viable
   adaptation for my requirements, not a universal rewrite.
3. Work in a separate local branch or copy. Keep my real settings outside
   Git. Disable or isolate unsupported modules safely and test that behavior.
   For v1.0.0, respect the existing build-profile constraints; do not treat
   the legacy recharge URL as a required service. Do not copy private links.
4. Do not install the existing AArch64 Cellular Bridge on an unknown modem.
   Identify and verify any new adapter interface first, beginning with
   read-only telemetry and synthetic fixtures. Do not guess AT commands,
   bypass authorization, or modify radio/APN settings.
5. Validate in an isolated environment with recovery materials. Check
   dependencies, service absence, permission boundaries, resource use,
   correctness, and failure handling. Build an independently identified
   artifact and calculate its checksum.
6. Report changes, exact test environment, passed/failed/untested items,
   known limitations and rollback steps. Never claim compatibility from
   compilation alone or transfer the maintainer's production acceptance.
7. Do not install, flash, reboot, alter live settings, publish code or upload
   personal data without my explicit approval. Stop at a specific blocker
   when evidence, permissions or recovery material are missing.
```

### What to expect

A local, device-specific candidate and a redacted test report, not an official Lecco release. The user is responsible for testing and deciding whether to deploy. Do not submit unredacted evidence to GitHub. A compatibility report may be considered if the owner later permits it; no adaptation service or response time is promised.

## 简体中文

Lecco 主要针对[已验证的设备组合](compatibility.md#简体中文)维护，其他设备需自行适配。获得项目访问及使用授权后，可以借助 Codex、Claude Code 或其他 AI 编程工具，在独立本地副本进行适配。AI 辅助适配是可选方式，不赋予许可证、再分发权、设备访问权限或兼容认证。

开始前阅读[项目定位](PROJECT.md#简体中文)、[适配指南](adapting.md#简体中文)、[构建文档](BUILD.md#简体中文)及[安全政策](../SECURITY.md#简体中文)。使用获准的本地工作区，未经必要授权不向外部 AI 服务提供私有源码、真实部署信息、原始日志、凭据或设备标识；优先使用获准源码和合成、脱敏证据。

### 可直接复制给 AI 的提示词

```text
请根据我自己拥有且有权限操作的网络设备，独立适配 Lecco。
以我提供的准确源码提交或标签为基础，先阅读 README.md、
docs/PROJECT.md、docs/compatibility.md、docs/adapting.md、docs/BUILD.md、
docs/RECOVERY.md 和 SECURITY.md。

1. 仅询问或只读收集必要信息：路由器型号、硬件修订、OpenWrt
   版本及 target、CPU、包管理器、可用资源、所需模块与实际蜂窝接口。
   不泄露个人资料，不推测缺失的硬件能力。
2. 核查依赖、固定部署假设、界面和 RPC 契约及设备专用适配器。
   按我的实际需求选择最小可行适配，不重写为通用框架。
3. 在独立本地分支或副本修改，真实配置留在 Git 之外。对不支持的
   模块安全隔离或禁用，并验证相关行为。v1.0.0 仍有构建配置约束，
   不把历史充值网址当作必需服务，不复制私人链接。
4. 不向未知基带安装现有 AArch64 Cellular Bridge。先确认新适配器
   的真实接口，优先只读遥测与合成数据。不猜测 AT 命令，不绕过权限，
   不修改无线电或 APN 设置。
5. 在隔离环境保留回退材料并测试依赖、缺失服务、权限、资源、
   数据正确性及异常恢复。生成独立标识的候选产物并计算摘要。
6. 报告修改、准确测试环境、通过/失败/未测项、已知限制及回退步骤。
   不以编译成功代替兼容性实测，不沿用作者的生产验收结论。
7. 未经我明确授权，不安装、刷机、重启、修改生产设置、发布源码
   或上传个人资料。缺少必要证据、权限或回退材料时明确停止原因。
```

### 完成后应获得什么

独立的本地设备适配候选及脱敏测试报告，而非 Lecco 官方发行。使用者自行验证并决定是否部署；不得将未经脱敏的证据上传 GitHub。未来若所有者允许，可提交兼容性反馈，但项目不承诺适配服务或响应时限。
