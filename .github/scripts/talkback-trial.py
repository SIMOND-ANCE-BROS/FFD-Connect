"""TEMPORARY, never merged: reads the filter sheet with TalkBack (#356)."""
import os, re, socket, subprocess, time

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
        f.write(f"\n##### {step[0]}\n{log}")
    out = []
    for t in re.findall(r'^act\(\).*?action=SPEAK\s+text="([^"]*)"', log, re.M):
        if not out or out[-1] != t:
            out.append(t)
    return out


# `adb shell input` bypasses TalkBack: the fingers come from the emulator's own
# touch screen, through its console.
con = socket.create_connection(("localhost", 5554), 10)
con.settimeout(2)


def console(cmd):
    con.sendall((cmd + "\n").encode())
    time.sleep(0.004)


time.sleep(1)
print(con.recv(4096).decode()[-200:])
with open(os.path.expanduser("~/.emulator_console_auth_token")) as f:
    console("auth " + f.read().strip())
time.sleep(1)
print(con.recv(4096).decode()[-80:])


def finger(points, ms=12):
    for x, y in points:
        console(f"event mouse {int(x)} {int(y)} 0 1")
        time.sleep(ms / 1000)
    x, y = points[-1]
    console(f"event mouse {int(x)} {int(y)} 0 0")


def touch(x, y):
    finger([(x, y)] * 4, 60)


def tap2():
    for _ in range(2):
        finger([(540, 1300)] * 2, 20)
        time.sleep(0.09)


def swipe(way):
    finger([(540 + way * d, 1300) for d in range(-300, 301, 60)])


def do(name, act, wait=2.2):
    subprocess.run(["adb", "logcat", "-c"])
    act()
    time.sleep(wait)
    shot(name)
    print(f"{step[0]:02d} {name}: {said()}", flush=True)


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
    sh(f"sed -i '/pref_log_level\\|pref_tts_overlay/d' {f}")
    sh(f"sed -i 's#</map>#<string name=\"pref_log_level\">2</string><boolean name=\"pref_tts_overlay\" value=\"true\" /></map>#' {f}")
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

do("touch-filter-button", lambda: touch(843, 202))
do("double-tap-opens", tap2, 5)
for i in range(30):
    do("next", lambda: swipe(1))
for i in range(4):
    do("prev", lambda: swipe(-1))
do("touch-above-sheet", lambda: touch(540, 600))
do("touch-latines", lambda: touch(141, 1252))
do("double-tap-latines", tap2, 3)
do("double-tap-latines-again", tap2, 3)
do("touch-close", lambda: touch(997, 792))
do("double-tap-close", tap2, 4)
do("next-after-close", lambda: swipe(1))
