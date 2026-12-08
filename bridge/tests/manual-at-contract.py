"""Local-only contract checks; no device, D-Bus, AT, or network activity."""
from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / "usb-http/bridge.c").read_text(encoding="utf-8")
manual = (ROOT / "manual-at.c").read_text(encoding="utf-8")
header = (ROOT / "manual-at.h").read_text(encoding="utf-8")
binary = ROOT / "dist/lecco-cellular-bridge-1.3.1-terminal-aarch64"
assert binary.is_file()
identity=json.loads((ROOT/"dist/BRIDGE-IDENTITY.json").read_text(encoding="utf-8"))
assert hashlib.sha256(binary.read_bytes()).hexdigest() == identity["sha256"]
assert b"Lecco Cellular Bridge 1.3.1 Terminal USB HTTP" in binary.read_bytes()
commands = ("AT+CESQ", "AT+CEREG?", "AT+C5GREG?", "AT+CGMR", "AT+CSQ", "AT+CGMI", "AT+CGMM", "AT+CFUN?", "AT+CPIN?", "AT+COPS?")
for command in commands:
    assert f'"{command.removeprefix("AT+").rstrip("?").lower()}", "{command}"' in manual
assert '"POST %s HTTP/1.1"' in source and 'manual_at_id_parse(path' in source
assert 'Content-Length' in source and 'if (!cellular && !length) return 400' in source
assert 'Origin' in source and 'Transfer-Encoding' in source
assert 'MANUAL_AT_MS 3000' in manual and 'MANUAL_AT_REPLY_CAP 1024' in header
assert 'MANUAL_BUSY' in manual and 'MANUAL_STATE_UNKNOWN' in manual
assert 'uncertain' in manual and 'terminal_status' in manual
assert 'has_long_digits' in manual and '[redacted]' in manual
assert 'SendAtcmd' in manual and 'org.ofono.Modem' in manual
assert '--manual-at' in source
assert 'GET /v1/cellular HTTP/1.1' in source
print('MANUAL_AT_CONTRACT_PASS')
print('NO_DEVICE_OR_AT_TRAFFIC')
