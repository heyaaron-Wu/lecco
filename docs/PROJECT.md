# Project positioning · 项目定位

[English](#english) · [简体中文](#简体中文)

## English

**Your network, in focus**

Lecco is a lightweight, local-first network management workspace for OpenWrt, built around a real-world personal network setup. It brings connection monitoring, proxy management, cellular connectivity, connected devices, traffic insights, diagnostics and backup into one focused interface.

### Audience and support

The maintainer's actual network is the primary development and maintenance target. The validated v1.0.0 reference setup is Xiaomi Mi Router 3G with OpenWrt 23.05.4 and the maintained Soyealink SY108-series communication case for Huawei phones, connected via USB RNDIS. The exact retail case submodel and modem chipset remain unconfirmed. See [Compatibility](compatibility.md).

Other hardware is not officially supported. Authorized users may independently investigate, adapt and validate their own configurations; see [Adaptation](adapting.md) and [AI-assisted adaptation](AI-ADAPTATION.md). The maintainer is not committed to building drivers, providing universal installers or testing every router, firmware or modem combination.

### Product principles

- Local operation alongside LuCI; no required cloud account or service.
- Efficient operation on resource-constrained routers, with desktop/mobile and light/dark interfaces.
- Independently maintained OpenWrt core and device-specific Cellular Bridge. Architecture-independent core packaging is not universal compatibility. Optional-service behavior outside the reference setup requires independent validation.
- Explicit unknown, stale and unavailable states; never invent telemetry or attribute a change without evidence.
- Separate read-only access and authenticated management; protect real device identifiers, network configuration and credentials. No personal URLs in shared artifacts.
- AI may assist development, investigation and adaptation; AI is not a runtime requirement or a substitute for real hardware evidence. External AI services have separate data-handling boundaries.

### Scope and non-goals

Network status, OpenClash/Mihomo integration, supported cellular telemetry, manually authorized AT operations, connected devices, traffic and allowance history, website connectivity, diagnostics and backups are in scope as implemented and validated. Lecco does not replace firmware, LuCI or a proxy engine. It does not provide DDNS, WAN bandwidth tests, payment processing, cloud management or universal modem drivers. Radio locks and APN writes are not exposed. A fixed legacy recharge entry and required build field remain in v1.0.0; making personal shortcuts optional is a maintenance direction, not an already shipped change.

### Maintenance and distribution

Maintain the existing setup first. Prioritize real defects, safety, privacy, reliable data, resource efficiency and coherent UI. Do not pursue unrelated hardware ports solely to expand a compatibility list. Small improvements that separate personal configuration from shared code are worthwhile when independently validated.

Only software that passes production acceptance receives a stable release number. Development commits and candidates do not. Documentation updates do not require new software versions. Cellular Bridge retains an independent version line.

The source snapshot, brand assets, and device-specific Bridge have separate release scopes. See the applicable license and third-party notices. See the [disclaimer](../DISCLAIMER.md) for use and responsibility boundaries.

## 简体中文

**网络尽在掌握**

Lecco 是一款源于真实个人网络需求的轻量化、本地优先的 OpenWrt 网络管理工作台，将连接监控、代理管理、蜂窝通信、联网设备、流量分析、诊断和备份集中在一个清晰的界面中。

### 目标用户与维护边界

作者实际使用的网络是主要开发和维护对象。v1.0.0 已验证参考环境为小米路由器 3G / OpenWrt 23.05.4 与当前数源科技 Soyealink SY108 系列通信壳（适配华为手机），通过 USB RNDIS 接入。通信壳精确零售子型号及基带芯片仍未确认，详见[兼容性](compatibility.md#简体中文)。

其他设备需自行适配，项目不承诺官方兼容支持。获得使用授权的用户可自行研究、适配与验收，参考[设备适配指南](adapting.md#简体中文)及[AI 辅助适配指南](AI-ADAPTATION.md#简体中文)。作者不承担逐台适配、制作通用安装器或覆盖所有路由器、固件与基带组合的义务。

### 产品原则

- 本地运行，与 LuCI 共存，不要求云端账号或服务。
- 兼顾硬件资源有限的设备、桌面与移动端以及深浅主题体验。
- OpenWrt 核心与专用 Cellular Bridge 独立维护。架构无关的软件包不等于通用兼容；参考环境之外的缺失服务行为需要独立验证。
- 明确区分未知、过期与不可用数据；不编造遥测或无证据归因。
- 只读与认证管理权限分离，保护真实设备标识、网络配置和凭据；共享产物不得含私人链接。
- AI 用于协助开发、调查与适配，而非运行时依赖或硬件实测的替代。外部 AI 服务有独立的数据处理边界。

### 功能与适用范围

现有功能范围包括网络状态、OpenClash/Mihomo、设备支持的蜂窝遥测、经授权的手动 AT、联网设备、流量及套餐记录、网站连通性、诊断与备份，以实际实现和验证为准。Lecco 不替代路由器固件、LuCI 或代理内核，不提供 DDNS、WAN 带宽测速、支付处理、云端管理或通用基带驱动。未开放锁频、锁小区及 APN 写入。v1.0.0 仍含固定历史充值入口及必填构建字段，将个人快捷入口改为可选是维护方向，并非已发行功能。

### 维护与分发

优先维护当前实际环境，解决真实缺陷、安全、隐私、数据可靠性、资源消耗及交互问题。不为扩充兼容列表而主动适配无实际需求的硬件。个人配置与共享源码分离等有价值的小改进需独立验证。

只有通过生产验收的软件基线才计入正式版本，开发提交及候选不计入正式版本，文档更新不增加软件版本号。Cellular Bridge 保持独立版本。

核心源码、品牌资源和专用 Bridge 各有独立的发行范围。请查阅适用的许可证及第三方声明。使用风险及责任范围见[免责声明](../DISCLAIMER.md#简体中文)。
