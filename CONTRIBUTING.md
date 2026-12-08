# Contributing · 参与贡献

[English](#english) · [简体中文](#简体中文)

## English

Lecco is a personal, local-first project maintained around a [reference network setup](docs/compatibility.md). Feedback and small, well-tested fixes are welcome from users. There is no promise of individual device ports or a support response time.

Before opening an issue, read the [FAQ](docs/FAQ.md), [compatibility guide](docs/compatibility.md) and [device adaptation guide](docs/adapting.md). For other hardware, the [AI adaptation guide](docs/AI-ADAPTATION.md) is a useful starting point.

For a bug report, include the Lecco version or commit, device model, firmware, relevant integration, expected behavior and actual behavior. Use synthetic or redacted examples. Report suspected vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

For a code contribution:

1. Read [AGENTS.md](AGENTS.md), the [source map](docs/SOURCE-MAP.md) and [build guide](docs/BUILD.md).
2. Work on a separate branch or local copy. Keep changes focused and respect the existing authorization boundaries.
3. Run the relevant offline or isolated tests and describe what was tested, what failed and what remains untested.
4. Submit only material you have the right to contribute under the applicable license. Identify third-party material and retain required notices. Do not include private deployment profiles, device identifiers, credentials or real logs.

A successful build is not proof of hardware compatibility. Contributions are reviewed at the maintainer's discretion; never deploy a change to someone else's device without authorization.

See [brand usage](docs/BRAND.md) and [third-party notices](docs/THIRD-PARTY-NOTICES.md).

## 简体中文

Lecco 是以[实际使用设备](docs/compatibility.md#简体中文)为主要维护对象的个人本地网络管理项目。欢迎用户反馈问题、提交经过测试的小型修复，但不承诺逐台适配设备或固定的响应时间。

反馈前请先阅读[常见问题](docs/FAQ.md#简体中文)、[兼容性说明](docs/compatibility.md#简体中文)和[设备适配指南](docs/adapting.md#简体中文)。其他硬件可参考 [AI 辅助适配指南](docs/AI-ADAPTATION.md#简体中文)自行适配。

反馈问题时，请提供 Lecco 版本或提交、设备型号、固件版本、涉及的功能、预期表现与实际表现。截图和日志须脱敏。疑似安全漏洞请按[安全声明](SECURITY.md#简体中文)私下报告，不要直接公开复现细节。

提交代码时：

1. 先阅读 [AGENTS.md](AGENTS.md#简体中文)、[源码结构](docs/SOURCE-MAP.md#简体中文)和[构建指南](docs/BUILD.md#简体中文)。
2. 使用独立分支或本地副本，聚焦实际问题，保留原有权限边界。
3. 运行受影响功能的离线或隔离测试，说明已测试、失败及未测试的内容。
4. 仅提交有权按适用许可证贡献的内容，说明第三方来源并保留许可声明。不要上传私人配置、设备标识、凭据或生产原始日志。

编译成功不等于设备兼容。维护者按实际情况审查贡献；未经授权不得在他人设备上部署改动。

另见[品牌使用说明](docs/BRAND.md#简体中文)与[第三方声明](docs/THIRD-PARTY-NOTICES.md#简体中文)。
