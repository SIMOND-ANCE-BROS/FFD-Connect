"""TEMPORARY, never merged: reads the filter sheet with TalkBack (#356)."""
import os, re, subprocess, time

OUT = os.environ["OUT"]
APP = os.environ["APP"]
TB = "com.google.android.marvin.talkback"
SVC = f"{TB}/{TB}.TalkBackService"


def sh(cmd):
    r = subprocess.run(["adb", "shell", cmd], capture_output=True, text=True)
    return (r.stdout + r.stderr).strip()


step = [0]


def shot(name):
    step[0] += 1
    with open(f"{OUT}/tb-{step[0]:02d}-{name}.png", "wb") as f:
        f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def said():
    log = subprocess.run(["adb", "logcat", "-d", "-v", "raw"], capture_output=True, text=True).stdout
    with open(f"{OUT}/tb-logcat.log", "a") as f:
        f.write(f"\\n##### {step[0]}\\n{log}")
    return re.findall(r'(?i)(?:speak|text)[^"\\n]{0,40}"([^"\\n]+)"', log)


def do(name, cmd, wait=1.8):
    sh("logcat -c")
    sh(cmd)
    time.sleep(wait)
    shot(name)
    print(f"{step[0]:02d} {name}: {said()}", flush=True)


def tap2(x, y):
    return f"input tap {x} {y}; input tap {x} {y}"


NEXT = "input swipe 250 1300 850 1300 90"
PREV = "input swipe 850 1300 250 1300 90"

print(subprocess.run(["adb", "root"], capture_output=True, text=True).stdout)
time.sleep(5)
subprocess.run(["adb", "wait-for-device"])
subprocess.run(["adb", "reverse", "tcp:3000", "tcp:3000"])
print(sh("pm list packages | grep -iE 'talkback|accessib|tts'"))
path = sh(f"pm path {TB}")
if not path:
    raise SystemExit("TalkBack absent from this image")
print(sh(f"dumpsys package {TB} | grep -m1 versionName"))
sh(f"pm grant {TB} android.permission.POST_NOTIFICATIONS")
sh(f"settings put secure enabled_accessibility_services {SVC}")
sh("settings put secure accessibility_enabled 1")
time.sleep(12)
shot("enabled")
print(sh(f"ls -R /data/user_de/0/{TB}/shared_prefs /data/data/{TB}/shared_prefs"))
for d in (f"/data/user_de/0/{TB}", f"/data/data/{TB}"):
    f = f"{d}/shared_prefs/{TB}_preferences.xml"
    if "No such" in sh(f"ls {f}"):
        continue
    sh(f"sed -i '/pref_log_level\\\\|pref_tts_overlay/d' {f}")
    sh(f"sed -i 's#</map>#<string name=\\"pref_log_level\\">2</string><boolean name=\\"pref_tts_overlay\\" value=\\"true\\" /></map>#' {f}")
    print(f, sh(f"grep -c pref_tts_overlay {f}"))
sh(f"am force-stop {TB}")
sh(f"settings put secure enabled_accessibility_services {SVC}")
sh("settings put secure accessibility_enabled 1")
time.sleep(8)
act = sh(f"cmd package resolve-activity --brief {APP}").splitlines()[-1]
sh(f"am start -n {act}")
time.sleep(4)
print(sh("dumpsys accessibility | grep -iE 'touchExploration|Enabled services|Bound services' | head"))
shot("app-front")

W = [int(v) for v in re.findall(r"\\d+", sh("wm size"))][-2:]
print("size", W)
do("tab-touch", f"input tap {int(W[0]*.40)} {int(W[1]*.935)}")
do("tab-open", tap2(int(W[0] * .40), int(W[1] * .935)), 4)
do("filter-touch", f"input tap {int(W[0]*.754)} {int(W[1]*.084)}")
do("sheet-open", tap2(int(W[0] * .754), int(W[1] * .084)), 4)
for i in range(24):
    do("next", NEXT)
do("touch-under-sheet", f"input tap {W[0]//2} {int(W[1]*.25)}")
for i in range(3):
    do("prev", PREV)
for i in range(6):
    do("next-again", NEXT)
do("activate", tap2(W[0] // 2, int(W[1] * .6)), 3)
do("activate-again", tap2(W[0] // 2, int(W[1] * .6)), 3)
