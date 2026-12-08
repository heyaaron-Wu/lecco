<p align="center">
  <img src="./media/lecco/readme-brand.svg" alt="Lecco" width="240">
</p>

<h3 align="center">网络尽在掌握</h3>

<p align="center">为 OpenWrt 打造的轻量本地网络管理工具</p>

<p align="center"><a href="./README.md">English</a> · <strong>简体中文</strong></p>
<p align="center"><a href="./docs/getting-started.md#简体中文">快速入门</a> · <a href="./docs/compatibility.md#简体中文">兼容性</a> · <a href="./CHANGELOG.md#简体中文">更新记录</a> · <a href="https://github.com/heyaaron-Wu/lecco/releases/tag/v1.0.0">下载源码</a></p>

---

查看网络状态、切换代理节点、监测蜂窝信号、了解流量用量，不必再来回切换多个管理后台。Lecco 将日常网络管理集中在一个界面里。

Lecco 最初为 **小米路由器 3G**（OpenWrt 23.05.4）与 **数源科技 Soyealink SY108 系列 5G 通信壳（适配华为手机）**开发，目前也以这套设备为主要维护对象。其他硬件和固件组合尚未验证，可参考 [AI 辅助适配指南](docs/AI-ADAPTATION.md#简体中文) 自行适配。

从真实的家庭网络管理需求出发，Lecco 与 LuCI 共存，只在本地运行，无需注册云端账号。

<p align="center"><a href="./docs/gallery.md#简体中文"><img src="./media/lecco/hero.webp" alt="Lecco 桌面深色与手机浅色首页" width="960"></a></p>

*展示图片均使用模拟数据，手机界面通过浏览器的移动端视口截取。*

## 网络管理 一站搞定

| | |
| --- | --- |
| **网络概览** — 连接状态、网络质量及系统资源 | **OpenClash** — 节点选择、延迟检测及节点变化记录 |
| **蜂窝网络与 AT** — 设备支持的蜂窝网络数据、手动 AT 命令及收藏 | **联网设备** — 局域网客户端、地址、自定义名称及备注 |
| **流量统计** — 使用记录、历史趋势与套餐用量 | **诊断与备份** — 连通性检测、事件时间线及版本化备份 |

<p align="center"><a href="./media/lecco/openclash-desktop-dark.webp"><img src="./media/lecco/openclash-desktop-dark.webp" alt="深色主题下展开的 OpenClash 策略组" width="760"></a></p>

<p align="center"><a href="./media/lecco/cellular-desktop-light.webp"><img src="./media/lecco/cellular-desktop-light.webp" alt="浅色蜂窝概况，展示注册状态、服务小区频点和信号读数" width="760"></a></p>

更多桌面和手机界面见[产品图库](./docs/gallery.md#简体中文)。

## 简单好用，也足够专业

- **本地优先** — 无需云端账号
- **轻量运行** — 兼顾路由器有限的硬件资源
- **多端适配** — 支持电脑与手机，提供深浅两种主题
- **隐私保护** — 只读与管理权限分离，敏感 AT 响应默认脱敏
- **模块化** — OpenWrt 核心与 Cellular Bridge 独立维护

## 开始使用

[Lecco v1.0.0](https://github.com/heyaaron-Wu/lecco/releases/tag/v1.0.0) 是首个公开源码版本，以 Lecco 0.5.0-12.53 与 Cellular Bridge 1.3.1 为参考基线。参考构建已在小米路由器 3G（MT7621）、数源科技 SY108 系列通信壳、桌面浏览器及 iPhone Safari 上验证。公开源码须在部署前独立验收。通信壳精确子型号与基带芯片尚未确认。

Lecco 基于 OpenWrt / LuCI；OpenClash 功能依赖本机兼容服务。Cellular Bridge 是针对已测试通信壳的独立 AArch64 适配器，并非通用基带驱动。其他 OpenWrt 设备或 SY108 子型号可能需要适配及独立验收。构建前请阅读[兼容性说明](docs/compatibility.md#简体中文)。

已通过生产验收的 IPK 包含私人部署配置，因此只保存在本地，不在仓库中分发。如需使用，请参考[快速入门](docs/getting-started.md#简体中文)，自行构建并验证安装包。

可在[发行页面](https://github.com/heyaaron-Wu/lecco/releases/tag/v1.0.0)下载 ZIP 或 tar.gz 源码压缩包，不提供预编译 IPK 或 Bridge 可执行文件。Bridge 专属遥测及实机 AT 执行需要独立构建与设备验证。

## 文档

| 使用 Lecco | 设备适配 |
| --- | --- |
| [快速入门](docs/getting-started.md#简体中文) · [常见问题](docs/FAQ.md#简体中文) · [产品图库](docs/gallery.md#简体中文) | [兼容性](docs/compatibility.md#简体中文) · [设备适配](docs/adapting.md#简体中文) · [AI 辅助适配](docs/AI-ADAPTATION.md#简体中文) |

| 开发与维护 | 安全与恢复 |
| --- | --- |
| [项目定位](docs/PROJECT.md#简体中文) · [源码结构](docs/SOURCE-MAP.md#简体中文) · [构建与测试](docs/BUILD.md#简体中文) | [安全与隐私](SECURITY.md#简体中文) · [恢复指南](docs/RECOVERY.md#简体中文) · [第三方声明](docs/THIRD-PARTY-NOTICES.md#简体中文) |


[发行说明](docs/RELEASING.md#简体中文) · [参与贡献](CONTRIBUTING.md#简体中文) · [品牌使用](docs/BRAND.md#简体中文) · [许可证](LICENSE)

## 项目维护者

由 [heyaaron-Wu](https://github.com/heyaaron-Wu) 维护。版权署名保留为 Copyright (c) 2026 Lecco Contributors。欢迎在适用许可范围内参与贡献。

---

<p align="center"><sub><a href="DISCLAIMER.md#简体中文">免责声明</a> · <a href="SECURITY.md#简体中文">安全与隐私</a> · <a href="docs/THIRD-PARTY-NOTICES.md#简体中文">第三方声明</a></sub></p>
