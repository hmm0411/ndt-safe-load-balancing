# Static files from the current folder + read-only proxy of GET /api and /health to the orchestrator.
# --mock answers with simulated data (ids start with MOCK) so the LIVE view can be seen without the stack.
import sys
import json
import math
import datetime
import urllib.request
import http.server
import ctl

PORT = int(sys.argv[1])
MOCK = "--mock" in sys.argv
UP = "http://127.0.0.1:9000"
n = [0]


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def mock(p):
    if p.startswith("/health"):
        return {"status": "ok", "mock": True}
    if p.startswith("/api/v1/twin/forecast"):
        return {
            "created_at": now(),
            "model_version": "MOCK",
            "horizon_seconds": 5,
            "controllers": [
                {
                    "controller_id": f"c{i}",
                    "predicted_utilization": 0.7,
                    "error_margin_utilization": 0.05,
                    "upper_utilization_bound": 0.78,
                    "overload_risk": False,
                    "ood_fallback": False,
                    "status": "OK",
                }
                for i in (1, 2, 3, 4)
            ],
        }
    if not p.startswith("/api/v1/twin/state"):
        return None
    n[0] += 1
    cs = [
        {
            "controller_id": f"c{i}",
            "processed_packet_in_rate": 600 + 300 * math.sin(n[0] / 5 + i),
            "safe_capacity_pps": 1000,
            "response_p95_ms": 3 + i,
            "managed_switch_count": 2,
        }
        for i in (1, 2, 3, 4)
    ]
    return {
        "snapshot_id": f"MOCK-{n[0]}",
        "created_at": now(),
        "controllers": cs,
        "switches": [
            {"switch_id": f"s{k}", "processed_packet_in_rate": 50 + k} for k in range(1, 9)
        ],
        "ownership": [
            {"switch_id": f"s{k}", "owner_controller_id": f"c{(k - 1) // 2 + 1}"}
            for k in range(1, 9)
        ],
        "quality": {
            "valid": True,
            "fresh": True,
            "complete": True,
            "consistent": True,
            "twinning_rate": 0.98,
            "quality_score": 0.9,
        },
    }


class H(http.server.SimpleHTTPRequestHandler):
    def reply(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path.startswith("/ctl/"):
            return self.ctl("POST")
        self.reply(405, b'{"error":"read-only proxy"}')

    def ctl(self, m):
        try:
            n = int(self.headers.get("content-length") or 0)
            code, o = ctl.handle(
                m, self.path.split("?")[0], self.headers, json.loads(self.rfile.read(n) or b"{}")
            )
        except Exception as e:
            code, o = 500, {"error": str(e)}
        self.reply(code, json.dumps(o).encode())

    def do_GET(self):
        p = self.path
        if p.startswith("/ctl/"):
            return self.ctl("GET")
        if not (p.startswith("/api/") or p.startswith("/health")):
            return super().do_GET()
        try:
            if MOCK:
                o = mock(p)
                return self.reply(404 if o is None else 200, json.dumps(o or {}).encode())
            with urllib.request.urlopen(UP + p, timeout=3) as r:
                self.reply(r.status, r.read())
        except Exception as e:
            self.reply(502, json.dumps({"error": str(e)}).encode())

    def end_headers(
        self,
    ):  # the browser must always take the newest JS (it kept an old cached copy)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


print("serving", PORT, "MOCK" if MOCK else "proxy " + UP)
http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
