#!/bin/dash
set -eu
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
mount -t proc proc /proc
mount -t sysfs sysfs /sys
app=/fixture/bridge
test=/fixture/test-runner
phase=network
bridge=''
finish() {
    [ -z "$bridge" ] || kill -TERM "$bridge" 2>/dev/null || :
    if [ "$1" -ne 0 ]; then
        echo "USB_FAIL $phase"
        for log in /tmp/bus.log /tmp/ofono.log /tmp/bridge.log; do
            [ ! -f "$log" ] || tail -10 "$log"
        done
    fi
    "$test" poweroff
}
trap 'finish "$?"' 0
/fixture/exited-worker
"$test" loopback
"$test" usb-fixture
phase=permissions
mkdir -p /run/dbus
echo 'lecco-bridge:x:290:290::/tmp:/bin/false' >> /etc/passwd
echo 'lecco-bridge:x:290:' >> /etc/group
dbus-daemon --nofork --config-file=/fixture/bus-stock.conf >/tmp/bus.log 2>&1 &
bus=$!
i=0
until [ -S /var/run/dbus/system_bus_socket ]; do
    i=$((i+1)); [ "$i" -lt 35 ] || exit 1
    sleep .1
done
"$test" ofono >/tmp/ofono.log 2>&1 &
i=0
until grep -q OFONO_READY /tmp/ofono.log; do
    i=$((i+1)); [ "$i" -lt 35 ] || exit 1
    sleep .1
done
if "$app" --probe-user >/tmp/probe; then exit 1; fi
grep -qx AUTH /tmp/probe
cp /fixture/lecco-bridge.conf /tmp/lecco-bridge.conf
reload_bus() { dbus-send --system --print-reply --dest=org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus.ReloadConfig >/dev/null; }
reload_bus
"$app" --probe-user | grep -qx CURRENT
"$test" as-user "$test" deny-method
echo RELOAD_AND_FIXED_METHODS_PASS
make_zone() {
    mkdir -p "/fixture/thermal/thermal_zone$1"
    printf '%s\n' "$2" >"/fixture/thermal/thermal_zone$1/type"
    printf '%s\n' "$3" >"/fixture/thermal/thermal_zone$1/temp"
    chmod 644 "/fixture/thermal/thermal_zone$1/type" "/fixture/thermal/thermal_zone$1/temp"
}
make_zone 7 pa5g-thmzone 35656
make_zone 2 soc-thmzone 0
make_zone 15 nrcp-thmzone -1000
make_zone 3 other-zone 9999
printf '%064d\n' 0 | tr 0 a > /tmp/token
chown 290:290 /tmp/token
chmod 600 /tmp/token

phase=scope
if "$app" --serve-usb /tmp/token 1 0.0.0.0 192.168.66.2; then exit 1; fi
if "$app" --serve-usb /tmp/token 1 192.168.66.1 8.8.8.8; then exit 1; fi
if "$app" --serve-usb /tmp/token 1 192.168.66.1 192.168.66.255; then exit 1; fi
ready() {
    i=0
    until awk '$2=="0142A8C0:4511" && $4=="0A"{n++} END{exit n!=1}' /proc/net/tcp; do
        i=$((i+1)); [ "$i" -lt 35 ] && kill -0 "$bridge" || exit 1
        sleep .1
    done
    awk '$2 ~ /:4511$/ && $4=="0A"{n++} END{exit n!=1}' /proc/net/tcp /proc/net/tcp6
    grep -Eq '^Uid:[[:space:]]+290[[:space:]]+290[[:space:]]+290[[:space:]]+290$' /proc/"$bridge"/status
    grep -Eq '^CapEff:[[:space:]]+0+$' /proc/"$bridge"/status
}
"$app" --serve-usb /tmp/token 3 192.168.66.1 192.168.66.3 >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo WRONG_PEER_READY
wait "$bridge"
bridge=''
"$app" --serve-usb /tmp/token 8 192.168.66.1 192.168.66.2 >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo ALLOWED_PEER_READY
sleep 2
printf '99999\n' >/fixture/thermal/thermal_zone2/temp
echo TEMPERATURE_CHANGED_WITHIN_CACHE
wait "$bridge"
bridge=''

phase=release-binary
/fixture/release-bridge --version | grep -Fxq 'Lecco Cellular Bridge 1.3.1 Terminal USB HTTP'
/fixture/release-bridge --serve-usb /tmp/token 8 192.168.66.1 192.168.66.2 >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo RELEASE_PEER_READY
wait "$bridge"
bridge=''

phase=production-bridge-fixture
/fixture/production-bridge --serve-usb /tmp/token 4 192.168.66.1 192.168.66.2 >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo PRODUCTION_120_READY
wait "$bridge"
bridge=''
test "$(grep -c '^MANUAL_FIXTURE$' /tmp/ofono.log || :)" = 0

phase=manual-at-fixture
sed '/  <\/policy>/i\    <allow send_destination="org.ofono" send_path="/ril_0" send_interface="org.ofono.Modem" send_member="SendAtcmd"/>' /fixture/lecco-bridge.conf >/tmp/lecco-bridge.conf
reload_bus
/fixture/prior-terminal --serve-usb /tmp/token 4 192.168.66.1 192.168.66.2 --manual-at >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo PRIOR_122_READY
wait "$bridge"
bridge=''
/fixture/release-bridge --serve-usb /tmp/token 16 192.168.66.1 192.168.66.2 --manual-at >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo MANUAL_AT_FIXTURE_READY
wait "$bridge"
bridge=''
test "$(grep -c '^MANUAL_FIXTURE$' /tmp/ofono.log)" = 20
cp /fixture/lecco-bridge.conf /tmp/lecco-bridge.conf
reload_bus
echo MANUAL_AT_FIXTURE_COMPLETE

phase=legacy-wire
/fixture/legacy-bridge --serve-usb /tmp/token 3 192.168.66.1 192.168.66.2 >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo LEGACY_PEER_READY
wait "$bridge"
bridge=''

phase=partial-temperature
printf '4294967296\n' >/fixture/thermal/thermal_zone2/temp
chmod 600 /fixture/thermal/thermal_zone7/temp
make_zone 21 nrcp-thmzone 41228
"$app" --serve-usb /tmp/token 3 192.168.66.1 192.168.66.2 >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo PARTIAL_THERMAL_READY
wait "$bridge"
bridge=''

phase=missing-temperature
mv /fixture/thermal/thermal_zone2 /fixture/thermal/outside
mv /fixture/thermal/thermal_zone7 /fixture/thermal/also-outside
mv /fixture/thermal/thermal_zone15 /fixture/thermal/reassigned
printf 'other-zone\n' >/fixture/thermal/thermal_zone21/type
"$app" --serve-usb /tmp/token 3 192.168.66.1 192.168.66.2 >/tmp/bridge.log 2>&1 &
bridge=$!
ready
echo MISSING_THERMAL_READY
wait "$bridge"
bridge=''

phase=cleanup
for mode in missing bad-type over-range duplicate disconnected strength-zero strength-max recovered; do
    printf '%s\n' "$mode" >/tmp/ofono-mode
    "$app" --serve-usb /tmp/token 2 192.168.66.1 192.168.66.2 >/tmp/bridge.log 2>&1 &
    bridge=$!
    ready
    echo "STRENGTH_READY $mode"
    wait "$bridge"
    bridge=''
done
rm /tmp/ofono-mode
awk '$2 ~ /:4511$/ && $4=="0A"{n++} END{exit n!=0}' /proc/net/tcp /proc/net/tcp6
rm /tmp/lecco-bridge.conf /tmp/token
reload_bus
if "$app" --probe-user >/tmp/probe; then exit 1; fi
grep -qx AUTH /tmp/probe
kill -0 "$bus"
echo USB_TRIAL_PASS
