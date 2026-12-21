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
find_text() {
  # Prints the centre of the first on-screen element whose text contains one of
  # the |-separated words in $1 (the app is in Hebrew or English, like the phone).
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null
  adb pull /sdcard/ui.xml /tmp/ui.xml > /dev/null
  python3 - "$1" <<'PY'
import re, sys
xml = open('/tmp/ui.xml', encoding='utf-8').read()
words = sys.argv[1].split('|')
for node in re.finditer(r'<node [^>]*>', xml):
    n = node.group(0)
    text = re.search(r' text="([^"]*)"', n).group(1) + ' ' + re.search(r' content-desc="([^"]*)"', n).group(1)
    if any(w in text for w in words):
        b = list(map(int, re.findall(r'\d+', re.search(r'bounds="([^"]*)"', n).group(1))))
        print((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
        break
PY
}
wait_text() {
  # The WebView can take a while to expose its content after a cold start: look
  # again every 3 seconds, for up to 45 seconds.
  local at=""
  for _ in $(seq 1 15); do
    at=$(find_text "$1")
    [ -n "$at" ] && break
    sleep 3
  done
  echo "$at"
}
tap_text() {
  local at; at=$(wait_text "$1")
  if [ -n "$at" ]; then adb shell input tap $at; else echo "::error::Could not find '$1' on screen"; adb pull /sdcard/ui.xml "$out/ui-missing.xml" > /dev/null; exit 1; fi
}
require_text() {
  [ -n "$(wait_text "$1")" ] || { echo "::error::Expected '$1' on screen ($2)"; adb pull /sdcard/ui.xml "$out/ui-missing.xml" > /dev/null; exit 1; }
}

# 1. Cold start: home screen (with the first-run tour).
adb shell am start -W -n "$pkg/.MainActivity"
shot 01-first-run 10
alive "launch"
require_text "סיור|סורקים|Scan" "the guided tour on first run"
tap_text "דילוג|Skip"
shot 02-home 3
require_text "סרקו ברקוד|Scan a barcode" "the home screen"

# 2. A product opened by deep link (the same screen a scan leads to).
adb shell am start -W -a android.intent.action.VIEW -d "salchacham://product/7290000066325" "$pkg"
shot 03-product 8
alive "opening a product"
# Prices come from the live site: before the first release there is none yet.
require_text "במבה|מחיר בכל הרשתות|Price at every chain" "the product screen"

# 3. Lists, deals and the account menu.
tap_text "רשימות|Lists"; shot 04-lists 3
require_text "עוד אין לך רשימה|No lists yet" "the empty lists screen"
tap_text "מבצעים|Deals"; shot 05-deals 3
require_text "מבצעים בדרך|Deals are coming" "the deals screen"
tap_text "תפריט חשבון|Account menu"; shot 06-account 3
require_text "1.0|גרסה|Version" "the account menu"
alive "visiting every tab"

# 4. The scanner button opens Google's code scanner (or offers to install it).
tap_text "סריקה|Scan"; sleep 2
tap_text "סרקו ברקוד|Scan a barcode"
shot 07-scanner 6
adb shell input keyevent KEYCODE_BACK
sleep 2
alive "opening the scanner"
echo "Emulator check passed"
ls -la "$out"
