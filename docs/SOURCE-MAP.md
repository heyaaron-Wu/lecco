# Source map · 源码结构

[English](#english) · [简体中文](#简体中文)

## English

This is a navigation aid for the v1.0.0 source layout, not a plugin SDK or a promise that modules can be reused unchanged on other hardware. Read [compatibility](compatibility.md) and [AI-assisted adaptation](AI-ADAPTATION.md) before porting.

| Path | Responsibility |
| --- | --- |
| [`luci-app-lecco/Makefile`](../luci-app-lecco/Makefile) | Core package metadata, dependencies and version |
| [`luci-app-lecco/htdocs/lecco/`](../luci-app-lecco/htdocs/lecco/) | Main browser interface, presentation, polling, preferences and feature views |
| [`luci-app-lecco/htdocs/luci-static/resources/`](../luci-app-lecco/htdocs/luci-static/resources/) | LuCI resource and view integration |
| [`root/usr/share/ucode/lecco/`](../luci-app-lecco/root/usr/share/ucode/lecco/) | Router-side telemetry, access, proxy, cellular, traffic, diagnostics and management logic |
| [`root/usr/share/lecco/`](../luci-app-lecco/root/usr/share/lecco/) | Lua helpers, collectors and local service integration |
| [`root/usr/share/rpcd/`](../luci-app-lecco/root/usr/share/rpcd/) | RPC and ACL definitions |
| [`root/etc/init.d/`](../luci-app-lecco/root/etc/init.d/) | Local service lifecycle |
| [`root/www/cgi-bin/`](../luci-app-lecco/root/www/cgi-bin/) | Router HTTP entry points |
| [`bridge/`](../bridge/) | Device-specific AArch64 Cellular Bridge implementation and tests |
| [`tools/`](../tools/) | Local profile materialization, package building and release checks |
| [`tests/`](../tests/) | Offline, fixture and targeted browser tests |
| [`media/lecco/`](../media/lecco/) | Synthetic-data product imagery |

For core changes, trace the browser entry through its router-side implementation and the associated authorization rules. For cellular changes, inspect the existing Bridge integration and the device-specific contracts; do not infer a general-purpose modem API. Keep real local configuration outside the repository. See [build and test](BUILD.md) and [security](../SECURITY.md).

## 简体中文

本页是 v1.0.0 源码布局的导航，不是插件 SDK，也不保证其他硬件可直接复用各模块。适配前先阅读[兼容性说明](compatibility.md#简体中文)及 [AI 辅助适配](AI-ADAPTATION.md#简体中文)。

| 路径 | 主要职责 |
| --- | --- |
| [`luci-app-lecco/Makefile`](../luci-app-lecco/Makefile) | 核心包版本、元数据与依赖 |
| [`luci-app-lecco/htdocs/lecco/`](../luci-app-lecco/htdocs/lecco/) | 主界面、显示、轮询、偏好与功能视图 |
| [`luci-app-lecco/htdocs/luci-static/resources/`](../luci-app-lecco/htdocs/luci-static/resources/) | LuCI 资源与视图集成 |
| [`root/usr/share/ucode/lecco/`](../luci-app-lecco/root/usr/share/ucode/lecco/) | 路由器端遥测、访问控制、代理、蜂窝、流量、诊断与管理逻辑 |
| [`root/usr/share/lecco/`](../luci-app-lecco/root/usr/share/lecco/) | Lua 辅助程序、采集与本地服务集成 |
| [`root/usr/share/rpcd/`](../luci-app-lecco/root/usr/share/rpcd/) | RPC 与 ACL 定义 |
| [`root/etc/init.d/`](../luci-app-lecco/root/etc/init.d/) | 本地服务生命周期 |
| [`root/www/cgi-bin/`](../luci-app-lecco/root/www/cgi-bin/) | 路由器 HTTP 入口 |
| [`bridge/`](../bridge/) | 专用 AArch64 Cellular Bridge 实现及测试 |
| [`tools/`](../tools/) | 本地配置实例化、打包和发行检查 |
| [`tests/`](../tests/) | 离线、合成样本及定向浏览器测试 |
| [`media/lecco/`](../media/lecco/) | 使用合成数据的产品展示图 |

修改核心时同时追踪浏览器入口、路由器端实现及授权规则。修改蜂窝功能时核对现有 Bridge 集成和专用设备契约，不将其视为通用基带接口。真实部署配置留在仓库之外。参考[构建测试](BUILD.md#简体中文)和[安全政策](../SECURITY.md#简体中文)。
