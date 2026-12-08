# Recovery and rollback

[English](#recovery-and-rollback) · [简体中文](#简体中文)

The first production release pairs Lecco 0.5.0-12.53 with Cellular Bridge 1.3.1.

| Component | Previous version | Exact rollback artifact SHA-256 |
| --- | --- | --- |
| Lecco | 0.5.0-12.52 | `0b91ba7df6fabe7905504aa7fd983ccdcce1d54612d90329a89a0f8eb139bce3` |
| Cellular Bridge | 1.3.0 | `9f4cc44bd7418548f824a3d833fdad6c4ba8172e0793a226a44a5f77104cb52d` |

Rollback packages, protected production configuration and the current traffic ledger remain in restricted local storage. When a critical failure is confirmed, preserve current valid data before rolling back the affected component using its exact artifact. On the Lecco side, retain the latest ledger. On the Bridge side, verify the binding between startup script and running binary digests, existing accounts and permissions, USB listener and anonymous request boundaries.

Check Lecco 12.53 with Bridge 1.3.0 first. Bridge 1.3.1 continues to provide masked responses to older clients. Viewing complete responses requires both upgraded components and the existing authenticated HTTPS management access.

## 简体中文

首发生产组合为 Lecco 0.5.0-12.53 与 Cellular Bridge 1.3.1。回退使用部署时单独保存的精确版本及其摘要。

| 组件 | 上一版本 | 精确回退文件 SHA-256 |
| --- | --- | --- |
| Lecco | 0.5.0-12.52 | `0b91ba7df6fabe7905504aa7fd983ccdcce1d54612d90329a89a0f8eb139bce3` |
| Cellular Bridge | 1.3.0 | `9f4cc44bd7418548f824a3d833fdad6c4ba8172e0793a226a44a5f77104cb52d` |

回退包、生产受保护配置和即时账本保存在受限本地归档。证实关键故障后，先保存当前有效数据，再按故障所属端执行精确回退。Lecco 侧保留最新账本；Bridge 侧同时核验启动脚本与运行二进制的摘要绑定、现有账户和许可、USB 监听及匿名请求边界。

Lecco 12.53 先搭配 Bridge 1.3.0 进行健康检查。Bridge 1.3.1 对旧客户端继续提供脱敏回执。查看完整回执要求升级后的双端和原有 HTTPS 管理授权。
