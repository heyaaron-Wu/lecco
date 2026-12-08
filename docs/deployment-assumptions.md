# 部署假设审查

当前开发针对[参考设备组合](compatibility.md#简体中文)。下表记录哪些值来自本地配置、动态运行态或专用协议，以及适配其他设备时需要核对的边界。

| 范围 | 代码 | 处理及边界 |
| --- | --- | --- |
| 本地网关和前端管理地址 | `tools/materialize-profile.py`、`tools/build-ipk.py`、`htdocs/lecco/access-mode.js` | 私有 `routerIPv4` 从仓库外输入。实例化树和本地 IPK 含该地址，需按个人资料保管。直接打包未实例化源码会拒绝。 |
| LAN、Host、Origin、HTTP 和 HTTPS | `root/usr/share/ucode/lecco/gateway.uc`、`proxy-control.uc` | 保留单一私网 IPv4 和 `/24` 来源、80/443、Host/Origin、转发头拒绝及 HTTPS 独立管理授权。来自浏览器的 Host 不用于发现可信端点。其他网段、域名、IPv6 或反代需要单独设计与负面测试。 |
| 充值或运营商门户 | `htdocs/lecco/index.html`、`registry.js`、`preference-storage.js` | 移除固定卡片及专用图标。兼容读取旧配置，但不使用其中的 `rechargeUrl`。现有快捷入口和存储键仍由原逻辑管理。 |
| 系统状态和 WAN | `root/usr/share/ucode/lecco/readonly.uc`、`uplink.uc`、`usage-source.uc` | 系统状态来自受限 ubus。逻辑 `wan` 是现有只读 ACL 契约。实时流量、账本沿用内核 IPv4 主路由选择的设备，无法判断时保留未知状态。 |
| 局域网设备、无线关联和 USB | `root/usr/share/ucode/lecco/lan-devices.uc`、`uplink.uc` | 保留网络、DHCP 与防火墙区的限定发现，默认路由设备不会因此进入 LAN 列表。`lan` 是接口查询失败后的既有回退。`usbN` 枚举仅用于上行详情提示。 |
| OpenClash/Mihomo | `root/usr/share/lecco/mihomo.lua` | 当前集成检查已知 OpenClash 配置形状和运行中的核心路径，使用本机回环控制端口 9090。端口、进程及认证是专用适配条件。核心上行流量不依赖 Mihomo。 |
| 通信壳与 Bridge | `root/usr/share/ucode/lecco/cellular.uc`、`root/usr/share/lecco/cellular.lua`、`bridge/` | 地址从设备本地受限配置读入。8080、9527、17681、`usb0` 令牌链路、固件匹配和信号算法属于现有专用适配。保留主备与字段语义，不扫描其他接口或改变接入方式。 |
| 系统与运行时依赖 | `luci-app-lecco/Makefile`、`tools/build-ipk.py` | 继续面向参考设备的 OpenWrt/LuCI/opkg 环境。`Architecture: all` 表示核心包没有本机机器码，兼容性以目标机的服务、权限和运行证据判定。 |

表中的 `htdocs/` 和 `root/` 均相对于 `luci-app-lecco/`。本轮只改动入口和本地构建依赖。网络访问、蜂窝适配、节点控制、账本及历史行为沿用参考设备实现。其他设备的测试方案见[适配指南](adapting.md)。
