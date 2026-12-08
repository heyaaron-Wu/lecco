# Lecco — AI collaboration instructions

[English](#english) · [简体中文](#简体中文)

## English

Read [project positioning](docs/PROJECT.md), [source map](docs/SOURCE-MAP.md), [compatibility](docs/compatibility.md), [build instructions](docs/BUILD.md), [security](SECURITY.md) and [release policy](docs/RELEASING.md) before making changes. These repository instructions guide collaboration; they do not grant device access, distribution rights or authorization to execute privileged operations.

- Prioritize the maintained reference setup. Fix real issues, avoid speculative hardware ports and unnecessary framework changes. Other users should follow the [AI adaptation guide](docs/AI-ADAPTATION.md) in their own authorized copy.
- Keep Lecco local-first, lightweight and independent of cloud services. No DDNS, WAN bandwidth testing, payment processing or universal modem driver promises.
- Inspect the exact source revision and current branch state first. Work on a separate candidate branch; preserve concurrent changes and immutable stable tags. Do not force-push, delete stable refs, or merge unaccepted runtime changes into main.
- Preserve local deployment profiles, traffic history, user preferences, existing network settings, Selector/Rule choices, authentication, ACLs and TLS. Never weaken access controls or infer unknown modem data. Treat unsupported or stale results explicitly.
- Never upload real recharge URLs, private configurations, raw production records, credentials or identifying network/device data. Review source history, binaries and images separately before authorized pushes.
- Use synthetic fixtures and an isolated environment. Reuse relevant valid test evidence and run targeted regression tests for affected behavior; do not claim tests or hardware compatibility without evidence. Preserve exact recovery materials.
- No production installation, reboot, configuration write, real AT operation or new device access without specific owner authorization. Manual AT stays within the established authenticated, device-specific boundary.
- The owner explicitly confirming an identified production version is stable starts the ordinary release workflow, subject to release gates. Do not publish a candidate just because local tests passed. Documentation-only changes do not require a software release.
- Preserve the approved license and respect the separate brand rights. Do not publish private source to external AI services without permission.
- Localize product copy independently for English and Simplified Chinese. Keep the Lecco brand and technical names intact; omit terminal punctuation in slogans, headings and short labels. Use natural sentences and normal punctuation in technical instructions. Link to the matching language; do not translate code, identifiers or file paths.
- Codex handles authorized local development and device testing; GPT coordinates repository documentation, review and release. Report exact changes, evidence, blockers and recovery implications concisely. Do not generate new tasks simply to increase version numbers.

## 简体中文

修改前阅读[项目定位](docs/PROJECT.md#简体中文)、[源码结构](docs/SOURCE-MAP.md#简体中文)、[兼容性](docs/compatibility.md#简体中文)、[构建文档](docs/BUILD.md#简体中文)、[安全政策](SECURITY.md#简体中文)和[发行规范](docs/RELEASING.md#简体中文)。本文件是协作约定，不授予设备访问、分发或特权操作权限。

- 优先维护已验证的参考设备，解决真实问题，不主动扩大硬件适配范围或引入无必要的框架。其他使用者在获准的独立副本中参考 [AI 适配指南](docs/AI-ADAPTATION.md#简体中文)自行适配。
- 保持本地优先与轻量运行，不引入云端依赖、DDNS、WAN 带宽测速、支付处理或通用基带驱动承诺。
- 先核对实际源码版本和远端分支。使用独立候选分支，保留并行修改和稳定标签；不强推、不删除稳定引用、不向 main 合并未获生产验收的运行代码。
- 保留本地部署配置、流量账本、用户偏好、网络设置、Selector/Rule 选择、认证、ACL 和 TLS。不削弱权限，不猜测基带数据，明确区分未知、过期及不可用。
- 禁止上传真实充值地址、个人配置、生产原始记录、凭据及网络或设备标识。推送前分别审查 Git 历史、二进制和图片。
- 使用合成数据与隔离环境；复用有效证据，对受影响内容做定向回归，保留精确回退材料。不虚报测试及硬件兼容性。
- 未经所有者针对具体操作授权，不安装生产设备、不重启、不修改配置、不执行真实 AT 或新增设备访问。手动 AT 遵守既有认证及设备专用边界。
- 所有者明确确认某个生产版本稳定后，启动常规发行流程，仍需通过关键门禁。本地测试通过不等同于正式发行；纯文档修改不增加软件版本。
- 保留已批准的许可证和独立品牌权利，不未经授权将私有源码提供给外部 AI 服务。
- 中英文产品文案分别按本土语言习惯撰写，避免逐字直译。保留 Lecco 品牌及技术专名；宣传语、标题和短标签不加末尾句号，技术正文保留正常标点。语言导航指向对应版本，代码、标识符及文件路径不翻译。
- Codex 负责获准的本地开发和实机测试；GPT 负责仓库文档、审查与发行协调。简洁报告实际变更、证据、阻塞及恢复影响，不为版本号新增任务。
