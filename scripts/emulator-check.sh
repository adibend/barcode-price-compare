#!/usr/bin/env bash
# Installs the APK on the running emulator, opens the main screens and saves a
# screenshot of each. Fails if the app crashes or never starts.
set -euo pipefail
apk="$1"; out="$2"
pkg=com.adibend.barcodeprice
mkdir -p "$out"

# A fresh emulator updates Google Play services in its first minutes, and Android then closes every app
# that is using them. Only when Android itself gives that as the reason is the check started again (up to
# 4 times). An app that crashes, or fails for any other reason, fails the check at once.
if [ "${3:-}" != once ]; then
  adb install -r "$apk"
  # Let that restart happen before the app opens, when it does: at most 2 minutes.
  gms=$(adb shell pidof com.google.android.gms.persistent || true)
  for _ in $(seq 1 24); do
    [ "$(adb shell pidof com.google.android.gms.persistent || true)" = "$gms" ] || { echo "Play services restarted"; sleep 15; break; }
    sleep 5
  done
  for try in 1 2 3 4; do
    if bash "$0" "$apk" "$out" once; then exit 0; fi
    if [ -z "$(adb shell pidof "$pkg")" ] && adb shell dumpsys activity exit-info "$pkg" | grep -m1 -A1 "process=$pkg " | grep -q "dying proc com.google.android.gms"; then
      echo "::warning::Android closed the app because Google Play services restarted (attempt $try). Starting the check again."
      adb shell pm clear "$pkg" > /dev/null
      sleep 20
    else
      exit 1
    fi
  done
  echo "::error::Google Play services kept restarting"; exit 1
fi

shot() { sleep "${2:-6}"; adb exec-out screencap -p > "$out/$1.png"; }
alive() { adb shell pidof "$pkg" > /dev/null || { echo "::error::The app is not running after $1"; adb logcat -d | tail -200; exit 1; }; }
find_text() {
  # Prints the centre of the first on-screen element whose text contains one of
  # the |-separated words in $1 (the app is in Hebrew or English, like the phone).
  # Remove the last dump first: when uiautomator fails ("null root node") it
  # leaves the old file, whose coordinates belong to the previous screen.
  adb shell rm -f /sdcard/ui.xml
  rm -f /tmp/ui.xml
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1 || true
  adb pull /sdcard/ui.xml /tmp/ui.xml > /dev/null 2>&1 || return 0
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
on_screen() {
  # What was on screen when a check failed, in the job log (made-up or public data only).
  echo "--- on screen:"
  python3 - <<'PY2' || true
import re
xml = open('/tmp/ui.xml', encoding='utf-8').read()
for n in re.findall(r'<node [^>]*>', xml):
    text = ' / '.join(x for x in (re.search(r' text="([^"]*)"', n).group(1), re.search(r' content-desc="([^"]*)"', n).group(1)) if x)
    if text: print(text[:100], re.search(r'bounds="([^"]*)"', n).group(1))
PY2
  adb logcat -d -s chromium:* Capacitor/Console:* AndroidRuntime:E | tail -20 || true
  echo "--- app process: $(adb shell pidof "$pkg" || echo gone); why it closed, if it did:"
  adb shell dumpsys activity exit-info "$pkg" 2>/dev/null | grep -E "reason=|description=|timestamp=" | head -12 || true
  adb logcat -d | grep -E "Capacitor" | grep -vE "Msg: \[object" | tail -40 | cut -c1-200 || true
  if adb shell pidof "$pkg" > /dev/null; then
    adb shell input tap 160 602; sleep 5; adb shell uiautomator dump /sdcard/after.xml > /dev/null 2>&1 || true
    echo "--- still answers a tap on Lists: $(adb shell cat /sdcard/after.xml | grep -cE "No lists yet|עוד אין לך רשימה" || true)"
  fi
  adb logcat -d -b main,system,crash,events | grep -E "$pkg|lowmemorykiller|am_proc_died|am_kill|am_anr|am_crash|wm_task_to_back|Fatal signal|ANR in|KEYCODE_HOME|goHome|GestureInput|input_focus" | grep -vE "chromium|Capacitor" | tail -40 | cut -c1-230 || true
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
  if [ -n "$at" ]; then
    echo "tap '$1' at $at (page: $(grep -oE '<node [^>]*class="android.webkit.WebView"[^>]*' /tmp/ui.xml | grep -oE 'bounds="[^"]*"' | tail -1))"
    adb shell input tap $at
  else echo "::error::Could not find '$1' on screen"; on_screen; adb exec-out screencap -p > "$out/failed.png"; exit 1; fi
}
open_screen() {
  # Taps $1 and waits for $2. A tap can land while the WebView is still busy
  # with the previous screen and be dropped, so tap once more before failing.
  tap_text "$1"
  for _ in 1 2 3 4 5; do [ -n "$(find_text "$2")" ] && return 0; sleep 3; done
  echo "First tap on '$1' did not open $3; tapping again"
  tap_text "$1"
  require_text "$2" "$3"
}
require_text() {
  [ -n "$(wait_text "$1")" ] || { echo "::error::Expected '$1' on screen ($2)"; on_screen; adb exec-out screencap -p > "$out/failed.png"; exit 1; }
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
for _ in 1 2 3 4; do [ -z "$(find_text "במבה|מחיר בכל הרשתות|Price at every chain")" ] || break; sleep 3; done
if [ -z "$(find_text "במבה|מחיר בכל הרשתות|Price at every chain")" ] && adb shell pidof "$pkg" > /dev/null; then
  echo "The link did not open the product; sending it once more"
  adb shell am start -W -a android.intent.action.VIEW -d "salchacham://product/7290000066325" "$pkg"
fi
shot 03-product 8
alive "opening a product"
# Prices come from the live site: before the first release there is none yet.
require_text "במבה|מחיר בכל הרשתות|Price at every chain" "the product screen"

# 3. Lists, deals and the account menu.
# Six rounds: a tab bar that moves or hides under Android's own bar shows up as a missed tap.
for round in 1 2 3 4 5 6; do
  open_screen "רשימות|Lists" "עוד אין לך רשימה|No lists yet" "the empty lists screen"; [ $round -gt 1 ] || shot 04-lists 2
  open_screen "מבצעים|Deals" "ירידות מחיר|Price drops|price drops" "the deals screen"; [ $round -gt 1 ] || shot 05-deals 2
  open_screen "תפריט חשבון|Account menu" "גרסה|Version" "the account menu"; [ $round -gt 1 ] || shot 06-account 2
done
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
