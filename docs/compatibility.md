# Compatibility

[English](#compatibility) · [简体中文](#简体中文)

## Tested hardware

| Component | Tested setup |
| --- | --- |
| Router | Xiaomi Mi Router 3G, MediaTek MT7621A (MIPS), OpenWrt 23.05.4, `ramips/mt7621` |
| Cellular device | Soyealink (数源科技) SY108-series 5G communication case for Huawei phones; device-reported family `Hi-SOYEASY108` |
| Connection | USB RNDIS (`rndis_host`) |
| Software | Lecco v1.0.0 (0.5.0-12.53) and Cellular Bridge 1.3.1 (AArch64) |

These details describe the maintained reference setup, not a device certification or support promise. The case's exact retail submodel, board revision, modem chipset and modem firmware remain unconfirmed. Other SY108 variants, router models and OpenWrt versions are untested.

Public product references: [Xiaomi specifications](https://www.mi.com/miwifi3g/specs), [OpenWrt firmware selector for this device](https://firmware-selector.openwrt.org/?id=xiaomi_mi-router-3g&target=ramips%2Fmt7621&version=23.05.4), [Soyealink case family information](https://www.nbd.com.cn/articles/2023-03-16/2713761.html), [SY108 variant reporting](https://www.c114.com.cn/news/51/a1226808.html). Public product specifications do not establish the exact hardware of the tested case.

## Reference connection

```mermaid
flowchart TD
    M[mobile network] --- C[SY108 communication case / Cellular Bridge]
    C -->|USB RNDIS| R[Xiaomi Mi Router 3G / OpenWrt / Lecco]
    R -->|LAN or Wi-Fi| D[Desktop browser]
    R -->|Wi-Fi| P[Mobile browser]
```

This is a logical overview of the reference setup, not a wiring or installation guide. For other hardware, see the [adaptation guide](adapting.md).

## Feature scope

| Area | Current evidence and scope |
| --- | --- |
| OpenWrt / LuCI | Only the reference Xiaomi Mi Router 3G / OpenWrt 23.05.4 combination has production validation; other combinations require their own tests. |
| OpenClash | Requires compatible local OpenClash/Mihomo interfaces. Node history records observed changes; an unknown actor remains unknown. |
| Cellular Bridge | AArch64 adapter validated on the maintained SY108-series case only, not a universal CPE driver. |
| Browsers | Desktop and iPhone Safari validated for the stable baseline; other browsers and devices are not a universal guarantee. |
| Cellular data | Fields are exposed only where supported by credible device evidence. Live SA/NSA, complete NCGI, CQI, modem firmware and die temperature remain unconfirmed on the maintained device. |
| Radio configuration | Band locking, cell locking and APN writes are not exposed. SIM provisioning, hardware, firmware and interface limits are distinct. |
| Out of scope | DDNS and WAN bandwidth speed tests. Website connectivity and proxy latency checks are separate features. |

A stable release describes the tested environment, not certification for every router, SIM or modem.

## 简体中文

### 已验证硬件

| 组件 | 已验收参考环境 |
| --- | --- |
| 路由器 | 小米路由器 3G，MediaTek MT7621A（MIPS），OpenWrt 23.05.4，`ramips/mt7621` |
| 蜂窝设备 | 数源科技 Soyealink SY108 系列 5G 通信壳（适配华为手机），设备识别名称 `Hi-SOYEASY108` |
| 连接方式 | USB RNDIS（`rndis_host`） |
| 软件 | Lecco v1.0.0（0.5.0-12.53）及 Cellular Bridge 1.3.1（AArch64） |

以上为当前实际维护和验证的参考环境，不代表对全系列产品的兼容认证或支持承诺。通信壳的精确零售子型号、板级修订、基带芯片及固件尚未确认；其他 SY108 子型号、路由器及 OpenWrt 版本尚未验证。

公开产品资料：[小米官方参数](https://www.mi.com/miwifi3g/specs)、[OpenWrt 官方固件选择器](https://firmware-selector.openwrt.org/?id=xiaomi_mi-router-3g&target=ramips%2Fmt7621&version=23.05.4)、[数源科技通信壳系列资料](https://www.nbd.com.cn/articles/2023-03-16/2713761.html)、[SY108 子型号报道](https://www.c114.com.cn/news/51/a1226808.html)。公开产品规格不能代替本机硬件识别证据。

### 参考连接关系

```mermaid
flowchart TD
    M[移动网络] --- C[SY108 通信壳 / Cellular Bridge]
    C -->|USB RNDIS| R[小米路由器 3G / OpenWrt / Lecco]
    R -->|LAN 或 Wi-Fi| D[电脑浏览器]
    R -->|Wi-Fi| P[手机浏览器]
```

上图展示实际设备之间的连接关系，并非接线或安装教程。其他硬件请阅读[设备适配指南](adapting.md#简体中文)。

### 功能范围

| 功能 | 适用条件与限制 |
| --- | --- |
| OpenWrt / LuCI | 仅小米路由器 3G / OpenWrt 23.05.4 参考组合已通过生产验收；其他设备及系统版本需自行测试。 |
| OpenClash | 依赖本机兼容的 OpenClash/Mihomo 接口。节点变化以实际观察为准，未知操作者不作推断。 |
| Cellular Bridge | AArch64 专用适配器，仅在当前 SY108 系列通信壳验证，不是通用 CPE 驱动。 |
| 浏览器 | 稳定基线已通过桌面及 iPhone Safari 验收，不代表全部浏览器或设备已验证。 |
| 蜂窝数据 | 仅展示有可信设备证据的数据；实时 SA/NSA、完整 NCGI、CQI、基带固件及结温仍未确认。 |
| 无线配置 | 未开放锁频、锁小区及 APN 写入。套餐、硬件、固件与接口限制分别判断。 |
| 不包含 | DDNS 与 WAN 带宽测速；网站连通性检测和代理延迟检测属于独立功能。 |

稳定发行代表已验证的实际环境，不等同于对所有路由器、SIM 或基带的兼容承诺。
