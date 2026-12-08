include $(TOPDIR)/rules.mk

LUCI_TITLE:=Lecco Precision network workspace
LUCI_DEPENDS:=+luci-base +rpcd-mod-ucode +ucode-mod-ubus +ucode-mod-fs +lua +luci-lib-nixio +luci-lib-jsonc
LUCI_PKGARCH:=all
PKG_VERSION:=0.5.0
PKG_RELEASE:=12.53
PKG_LICENSE:=MIT

define Lecco/StampVersion
	grep -q '@LECCO_VERSION@' "$(PKG_BUILD_DIR)/htdocs/lecco/index.html"
	sed -i 's/@LECCO_VERSION@/$(PKG_VERSION)-$(PKG_RELEASE)/g' "$(PKG_BUILD_DIR)/htdocs/lecco/index.html"
endef
Hooks/Prepare/Post += Lecco/StampVersion

include ../../luci.mk

# No native binaries. Precision state is separate from the traffic ledger.
