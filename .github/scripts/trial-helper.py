"""TEMPORARY (#1178): local helper of the simulator journeys: fake WDSF
calendar, admin decisions, Face ID, push and backend stop/start over HTTP."""
import datetime as dt, json, os, signal, subprocess, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

UDID, APP, ROOT = os.environ["UDID"], os.environ["APP"], os.environ["GITHUB_WORKSPACE"]
API = "http://localhost:3000/api/v1"
backend = None


def day(n):
    return (dt.date.today() + dt.timedelta(days=n)).isoformat()


GROUPS = [
    {"id": 9001, "location": "Paris", "country": "France", "startDate": day(-12), "endDate": day(-11)},
    {"id": 9002, "location": "Vienna", "country": "Austria", "startDate": day(20), "endDate": day(21)},
]
COMPS = [
    {"id": 1, "name": "World Open Latin Adult", "date": day(-12), "discipline": "Latin", "age": "Adult", "competitionType": "World Open", "status": "Closed", "location": "Paris", "country": "France"},
    {"id": 2, "name": "International Open Standard Senior I", "date": day(-11), "discipline": "Standard", "age": "Senior I", "competitionType": "International Open", "status": "Canceled", "location": "Paris", "country": "France"},
    {"id": 3, "name": "World Open Standard Adult", "date": day(20), "discipline": "Standard", "age": "Adult", "competitionType": "World Open", "status": "Registering", "location": "Vienna", "country": "Austria"},
]


def simctl(*args, **kw):
    return subprocess.run(["xcrun", "simctl", *args], check=True, capture_output=True, text=True, **kw).stdout


def notify(*args):
    simctl("spawn", UDID, "notifyutil", *args)


def call(path, body=None, token=None):
    req = urllib.request.Request(API + path, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"})
    if token:
        req.add_header("Authorization", "Bearer " + token)
    return json.load(urllib.request.urlopen(req, timeout=30))


def start():
    global backend
    log = open(os.environ["OUT"] + "/backend.log", "a")
    backend = subprocess.Popen(["node", "dist/src/main"], cwd=ROOT + "/apps/backend", stdout=log, stderr=log)
    for _ in range(90):
        try:
            urllib.request.urlopen("http://localhost:3000/health", timeout=2)
            return "up"
        except Exception:
            time.sleep(1)
    raise RuntimeError("backend did not start")


def stop():
    if backend:
        backend.send_signal(signal.SIGKILL)
        backend.wait()
    return "down"


def decide(q):
    token = call("/auth/login", {"username": "admin.e2e@ffd.com", "password": "TestE2e123!"})["access_token"]
    claims = call("/admin/license-claims", token=token)["data"]
    if q["do"] == "list":
        return claims
    body = {"takeOver": False} if q["do"] == "approve" else {"reason": q["reason"]}
    claim = next(c for c in claims if c["user"]["firstName"] == q["who"])
    return call(f"/admin/license-claims/{claim['id']}/{q['do']}", body, token)


def push(q):
    payload = {"aps": {"alert": {"title": q.get("title", "FFD Connect"), "body": "Notification d'essai"}, "sound": "default"},
               "gcm.message_id": str(time.time()), "type": q["type"]}
    simctl("push", UDID, APP, "-", input=json.dumps(payload))
    time.sleep(2)
    simctl("io", UDID, "screenshot", f"{os.environ['OUT']}/push-{q['type']}.png")
    return "sent"


def handle(path, q):
    if path == "/group":
        return GROUPS
    if path == "/competition":
        return COMPS
    if path == "/participant":
        return [{"id": 11}, {"id": 12}, {"id": 13}]
    if path.startswith("/participant/"):
        n = int(path.rsplit("/", 1)[1])
        return {"id": n, "rank": str(n - 10), "name": f"Danseur {n} - Danseuse {n}", "country": "France", "athletes": [{"min": n}]}
    if path == "/face":
        if q["do"] == "enroll":
            notify("-s", "com.apple.BiometricKit.enrollmentChanged", "1")
            notify("-p", "com.apple.BiometricKit.enrollmentChanged")
        else:
            notify("-p", "com.apple.BiometricKit_Sim.pearl." + q["do"])
        return "ok"
    if path == "/backend":
        return start() if q["do"] == "start" else stop()
    if path == "/claim":
        return decide(q)
    if path == "/push":
        return push(q)
    raise KeyError(path)


class H(BaseHTTPRequestHandler):
    def do_GET(self):
        u = urlparse(self.path)
        try:
            code, out = 200, handle(u.path, {k: v[0] for k, v in parse_qs(u.query).items()})
        except Exception as e:  # noqa: BLE001
            detail = e.read().decode() if hasattr(e, "read") else ""
            code, out = 500, {"error": repr(e), "detail": detail}
        data = json.dumps(out).encode()
        print(code, self.path, data[:300], flush=True)
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


print(start(), flush=True)
ThreadingHTTPServer(("127.0.0.1", 4000), H).serve_forever()
