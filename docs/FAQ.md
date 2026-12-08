# Frequently asked questions

[English](#frequently-asked-questions) · [简体中文](#简体中文)

**Does Lecco support my router or 5G modem?**  
The validated reference combination is Xiaomi Mi Router 3G / OpenWrt 23.05.4 with the maintained Soyealink SY108-series 5G communication case. Other hardware is untested; see [compatibility](compatibility.md). The exact case submodel is not confirmed.

**Does Lecco replace LuCI?**  
No. It runs alongside the existing local administration interface.

**Do I need a cloud account or Cellular Bridge?**  
No cloud account is required. Cellular Bridge is an optional device-specific adapter for cellular telemetry and manual AT access.

**Do I need a recharge account or payment service?**  
No. Add an optional external link under Settings → Shortcuts. The build ignores any legacy `rechargeUrl` value.

**Why did a proxy node change?**  
OpenClash automatic unlocking and other controllers can affect selectors. Lecco records observed changes and only attributes a cause where evidence supports it.

**Why is an AT request denied or masked?**  
Manual AT requires authenticated HTTPS management access. Authorized users may reveal or copy the latest complete response while it is available in short-lived page memory (up to 60 seconds). Ordinary history, export and backups remain masked. An expired or missing authorization is not a modem failure.

**Why are some cellular fields unknown?**  
Hardware, firmware, operator provisioning and interface capabilities vary. Missing data is not a zero reading or proof that the SIM is responsible.

**Where is the installation package?**  
The validated private production IPK remains local. See [getting started](getting-started.md) for building with your own profile. This snapshot does not include a Bridge binary.

**Is Lecco open source?**  
Lecco core and authorized Cellular Bridge source use MIT. Brand assets and third-party material have separate terms.

## 简体中文

**Lecco 支持我的路由器或 5G 设备吗？**  
目前实际验证的设备组合为小米路由器 3G / OpenWrt 23.05.4 与当前数源科技 Soyealink SY108 系列通信壳。其他硬件尚未验证，详见[兼容性](compatibility.md#简体中文)。通信壳的具体子型号尚未确认。

**Lecco 会替代 LuCI 吗？**  
不会。它与原有本地管理后台共存。

**需要云账号或 Cellular Bridge 吗？**  
不需要云账号。Cellular Bridge 是用于蜂窝遥测和手动 AT 的可选专用适配器。

**必须充值或开通支付服务吗？**  
不需要。可在「设置 → 快捷入口」添加外部链接。构建会忽略旧配置中的 `rechargeUrl`。

**为什么节点会自己变化？**  
OpenClash 自动解锁及其他控制端都可能改变策略选择。Lecco 记录实际变化，仅在证据充分时归因。

**为什么 AT 请求被拒绝，或响应内容被隐藏？**  
手动 AT 需要有效的 HTTPS 管理授权。管理员可在最新响应仍保存在页面内存时（最多 60 秒）查看或复制完整内容；普通历史、导出及备份继续脱敏。授权失败不代表基带故障。

**为什么部分蜂窝网络数据无法显示？**  
硬件、固件、运营商接入权限和接口能力存在差异。缺失数据不等于零，也不能仅凭未知值认定是 SIM 卡限制。

**在哪里下载安装包？**  
已通过生产验收的 IPK 含私人部署配置，只保存在本地。参考[快速入门](getting-started.md#简体中文)自行构建。该源码快照未附 Bridge 二进制。

**Lecco 已经开源了吗？**  
核心和获授权的 Cellular Bridge 源码采用 MIT。品牌资源及第三方材料适用各自条款。
