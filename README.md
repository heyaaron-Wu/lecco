<p align="center">
  <img src="./media/lecco/readme-brand.svg" alt="Lecco" width="240">
</p>

<h3 align="center">Your network, in focus</h3>

<p align="center">A lightweight, local-first dashboard for OpenWrt</p>

<p align="center"><strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="./docs/getting-started.md">Get started</a> · <a href="./docs/compatibility.md">Compatibility</a> · <a href="./CHANGELOG.md#english">Changelog</a> · <a href="https://github.com/heyaaron-Wu/lecco/releases/tag/v1.0.0">Download source</a></p>

---

Lecco brings your network into focus. Check your connection, switch proxy nodes, monitor cellular signals and track data usage without jumping between admin pages.

Built for a **Xiaomi Mi Router 3G** running OpenWrt 23.05.4 and a **Soyealink SY108-series 5G communication case for Huawei phones**. This is the setup we maintain and test. The [AI adaptation guide](docs/AI-ADAPTATION.md) can help you adapt it to other, untested hardware and firmware.

Built to simplify a real home network, Lecco runs alongside LuCI on your local network. No cloud account or remote service required.

<p align="center"><a href="./docs/gallery.md"><img src="./media/lecco/hero.webp" alt="Lecco desktop dashboard in dark mode and mobile dashboard in light mode" width="960"></a></p>

*All images use synthetic data. Mobile screenshots were captured in a browser viewport.*

## Everything in one place

| | |
| --- | --- |
| **Network overview** — Connection health and router resources | **OpenClash** — Proxy selection, latency checks and node change history |
| **Cellular & AT** — Device-supported telemetry and a manual AT terminal with favorites | **Connected devices** — LAN clients, addresses, custom names and notes |
| **Traffic insights** — Usage history and data allowance tracking | **Diagnostics & backup** — Connectivity checks, events and versioned backups |

<p align="center"><a href="./media/lecco/openclash-desktop-dark.webp"><img src="./media/lecco/openclash-desktop-dark.webp" alt="OpenClash in dark mode with an expanded proxy group" width="760"></a></p>

<p align="center"><a href="./media/lecco/cellular-desktop-light.webp"><img src="./media/lecco/cellular-desktop-light.webp" alt="Cellular overview in light mode with registration, serving frequency and signal readings" width="760"></a></p>

[Browse the product gallery](./docs/gallery.md) for more desktop and mobile views.

## Built for everyday use

- **Local-first** — Runs on your own network
- **Lightweight** — Built with limited router resources in mind
- **Responsive** — Desktop and mobile layouts, light and dark themes
- **Privacy-aware** — Separate read-only and management access, with sensitive AT responses masked by default
- **Modular** — Independently maintained OpenWrt core and Cellular Bridge

## Get started

[Lecco v1.0.0](https://github.com/heyaaron-Wu/lecco/releases/tag/v1.0.0) is the first public source release, based on the maintained Lecco 0.5.0-12.53 and Cellular Bridge 1.3.1 reference setup. The reference build was tested on the Xiaomi Mi Router 3G (MT7621), the Soyealink SY108-series communication case, desktop browsers and iPhone Safari. The public source requires independent validation before deployment. The exact case submodel and modem chipset remain unconfirmed.

Lecco requires OpenWrt/LuCI. OpenClash features depend on a compatible local service. Cellular Bridge is an AArch64 adapter for the tested communication case, not a universal modem driver. Other OpenWrt devices or SY108 variants may require adaptation and independent validation. See the [compatibility guide](docs/compatibility.md) before building.

The original production IPK contains private deployment settings and is not distributed from this repository. Follow the [getting-started guide](docs/getting-started.md) to prepare your own local build; validate that build independently before deploying it.

Download the ZIP or tar.gz source archive from the [release page](https://github.com/heyaaron-Wu/lecco/releases/tag/v1.0.0). No prebuilt IPK or Bridge executable is provided. Bridge-specific telemetry and live AT execution require a separately built and validated Bridge.

## Documentation

| Use Lecco | Adapt to your devices |
| --- | --- |
| [Getting started](docs/getting-started.md) · [FAQ](docs/FAQ.md) · [Product gallery](docs/gallery.md) | [Compatibility](docs/compatibility.md) · [Device adaptation](docs/adapting.md) · [AI-assisted adaptation](docs/AI-ADAPTATION.md) |

| Development & maintenance | Security & recovery |
| --- | --- |
| [Project positioning](docs/PROJECT.md) · [Source map](docs/SOURCE-MAP.md) · [Build & test](docs/BUILD.md) | [Security & privacy](SECURITY.md) · [Recovery](docs/RECOVERY.md) · [Third-party notices](docs/THIRD-PARTY-NOTICES.md) |


[Release notes](docs/RELEASING.md) · [Contributing](CONTRIBUTING.md) · [Brand usage](docs/BRAND.md) · [License](LICENSE)

## Maintainer

Maintained by [heyaaron-Wu](https://github.com/heyaaron-Wu). Copyright (c) 2026 Lecco Contributors. Contributions are welcome under the applicable licenses.

---

<p align="center"><sub><a href="DISCLAIMER.md">Disclaimer</a> · <a href="SECURITY.md">Security</a> · <a href="docs/THIRD-PARTY-NOTICES.md">Third-party notices</a></sub></p>
