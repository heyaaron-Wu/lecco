# Security and privacy

[English](#security-and-privacy) · [简体中文](#简体中文)

Lecco is maintained for local network use. Keep management access within trusted networks and use the existing authenticated HTTPS management boundary for privileged operations. Do not expose management or modem endpoints directly to the internet.

## Handling sensitive data

- Never commit credentials, tokens, cookies, private keys, real device or SIM identifiers, personal deployment settings, subscription/recharge links, traffic ledgers or raw production logs.
- Review screenshots, archives, binary assets and all reachable Git history before sharing or uploading.
- Manual AT requires authorized management access. The latest complete sensitive response is available only through the authorized HTTPS path and retained in page memory for at most 60 seconds. Ordinary history, logs, backups and ordinary exports remain masked.
- A source or binary change does not inherit the production acceptance of a previous artifact.

## Reporting an issue

Report suspected vulnerabilities privately to the repository maintainer via [Report a vulnerability](https://github.com/heyaaron-Wu/lecco/security/advisories/new). Do not place sensitive reproduction details in issues or pull requests. Use synthetic data when possible. No public security response SLA or disclosure program is currently declared.


## 简体中文

Lecco 面向本地网络使用。管理入口应位于可信网络内，特权操作沿用已认证的 HTTPS 管理边界。不要直接向互联网暴露管理或基带接口。

### 敏感信息处理

- 禁止提交密码、令牌、Cookie、私钥、真实设备或 SIM 标识、个人部署配置、订阅与充值链接、真实账本或生产原始日志。
- 上传或分享前检查截图、归档、二进制及全部可达 Git 历史。
- 手动 AT 需要管理授权。最新完整敏感回执仅通过已授权 HTTPS 路径获取，在页面内存最多保留 60 秒；普通历史、日志、备份及普通导出保持脱敏。
- 修改后的源码或二进制不能直接继承旧产物的生产验收资格。

### 安全问题报告

请通过 GitHub 的[私密漏洞报告](https://github.com/heyaaron-Wu/lecco/security/advisories/new)联系维护者。不要在 Issue 或 PR 中附带敏感复现资料，优先使用合成数据。本项目目前未声明公开漏洞响应时限或披露计划。

