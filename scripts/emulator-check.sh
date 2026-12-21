#!/usr/bin/env bash
# Installs the APK on the running emulator, opens the main screens and saves a
# screenshot of each. Fails if the app crashes or never starts.
set -euo pipefail
apk="$1"; out="$2"
pkg=com.adibend.barcodeprice
mkdir -p "$out"
adb install -r "$apk"

shot() { sleep "${2:-6}"; adb exec-out screencap -p > "$out/$1.png"; }
alive() { adb shell pidof "$pkg" > /dev/null || { echo "::error::The app is not running after $1"; adb logcat -d | tail -200; exit 1; }; }
tap_text() {
  # Taps the first on-screen element whose text matches $1 (from the UI dump).
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null
  adb pull /sdcard/ui.xml /tmp/ui.xml > /dev/null
  local bounds
  bounds=$(python3 - "$1" <<'PY'
import re, sys
xml = open('/tmp/ui.xml', encoding='utf-8').read()
for node in re.finditer(r'<node [^>]*>', xml):
    n = node.group(0)
    text = re.search(r' text="([^"]*)"', n).group(1) + re.search(r' content-desc="([^"]*)"', n).group(1)
    if sys.argv[1] in text:
        b = list(map(int, re.findall(r'\d+', re.search(r'bounds="([^"]*)"', n).group(1))))
        print((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
        break
PY
)
  if [ -n "$bounds" ]; then adb shell input tap $bounds; else echo "::warning::Could not find '$1' on screen"; fi
}

# 1. Cold start: home screen (with the first-run tour).
adb shell am start -W -n "$pkg/.MainActivity"
shot 01-first-run 10
alive "launch"
tap_text "דילוג"
tap_text "Skip"
shot 02-home 3

# 2. A product opened by deep link (the same screen a scan leads to).
adb shell am start -W -a android.intent.action.VIEW -d "salchacham://product/7290000066325" "$pkg"
shot 03-product 8
alive "opening a product"

# 3. Lists, deals and the account menu.
for tab in "רשימות:04-lists" "מבצעים:05-deals"; do
  tap_text "${tab%%:*}"; shot "${tab##*:}" 3
done
tap_text "תפריט חשבון"
shot 06-account 3
alive "visiting every tab"

# 4. The scanner button opens Google's code scanner (or offers to install it).
tap_text "סריקה"; sleep 2
tap_text "סרקו ברקוד"
shot 07-scanner 6
adb shell input keyevent KEYCODE_BACK
sleep 2
alive "opening the scanner"
echo "Emulator check passed"
ls -la "$out"
