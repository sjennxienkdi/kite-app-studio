"""Verify the package or Compose deployment with a new, disposable project store.

uv run --locked python scripts/check_delivery.py
uv run --locked python scripts/check_delivery.py --docker [--live]
uv run --locked python scripts/check_delivery.py --portable path/to/Kite
"""

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def run(*args, env=None, capture=False):
    result = subprocess.run(
        args,
        cwd=ROOT,
        env=env,
        check=True,
        text=True,
        encoding="utf-8",
        stdout=subprocess.PIPE if capture else None,
    )
    return result.stdout.strip() if capture else None


def free_port():
    with socket.socket() as sock:
        sock.bind((HOST, 0))
        return sock.getsockname()[1]


class Client:
    def __init__(self, port):
        self.port = port

    def call(
        self, path, method="GET", payload=None, *, status=200, headers=None, raw=False
    ):
        origin = f"http://{HOST}:{self.port}"
        fields = {"Origin": origin, "X-Kite-Client": "studio", **(headers or {})}
        body = None
        if payload is not None:
            fields["Content-Type"] = "application/json"
            body = json.dumps(payload).encode()
        conn = HTTPConnection(
            HOST, self.port, timeout=120 if path == "/api/generate" else 6
        )
        try:
            conn.request(method, path, body=body, headers=fields)
            response = conn.getresponse()
            data = response.read()
            require(
                response.status == status,
                f"{method} {path}: expected {status}, got {response.status}",
            )
            if raw or status >= 400:
                return data
            return json.loads(data)
        finally:
            conn.close()

    def check_host(self, live):
        page = self.call("/", raw=True).decode()
        asset = re.search(r'src="(/assets/[^"]+\.js)"', page)
        require(asset and len(self.call(asset[1], raw=True)) > 1000, "Missing entry JS")
        for name in ["encoder.q4", "lexicon.q4", "vocab.json", "intents.f32"]:
            data = self.call("/model/" + name, raw=True)
            require(
                data == (ROOT / "public/model" / name).read_bytes(),
                f"Incorrect asset {name}",
            )
        for path in [
            "/.env.local",
            "/.git/config",
            "/.kite/studio.sqlite",
            "/server/index.mjs",
        ]:
            self.call(path, status=404)
        self.call("/", headers={"Host": "invalid.example"}, status=403)
        self.call("/api/settings", headers={"X-Kite-Client": ""}, status=403)
        self.call(
            "/api/projects", headers={"Origin": "https://invalid.example"}, status=403
        )
        settings = self.call("/api/settings")
        require(
            set(settings) == {"product", "models", "defaultModel", "version"},
            "Unexpected settings",
        )
        require(settings["product"] == "kite-app-studio", "Unexpected application")
        require(self.call("/api/projects") == [], "Expected a new isolated database")
        if not live:
            require(
                settings["defaultModel"] == "local" and not settings["models"],
                "Expected offline mode",
            )
            self.call("/api/generate", "POST", {}, status=503)
        else:
            self.live_brief(settings["defaultModel"])
        print("PASS  assets, host/origin checks, API, model configuration")

    def live_brief(self, model):
        require(model != "local", "No configured model for the requested live test")
        payload = {
            "task": "brief",
            "model": model,
            "style": "auto",
            "prompt": "做一个给读书小组用的借还登记表，记录书名、借阅人、归还日期，可筛选未归还的书。",
        }
        data = self.call("/api/generate", "POST", payload, raw=True)
        events = [json.loads(line) for line in data.splitlines() if line.strip()]
        require(
            events and events[-1]["type"] == "done", "Model stream did not complete"
        )
        answer = "".join(e["text"] for e in events if e["type"] == "delta").strip()
        brief = json.loads(
            answer.removeprefix("```json")
            .removeprefix("```")
            .removesuffix("```")
            .strip()
        )
        require(
            all(brief.get(k) for k in ["title", "goal", "features", "design"]),
            "Invalid brief",
        )
        print(
            f"PASS  real model returned a brief with {len(brief['features'])} features"
        )

    def write_fixture(self):
        project_id, version = str(uuid4()), str(uuid4())
        project = f"/api/projects/{project_id}"
        revision = {
            "id": version,
            "created": int(time.time() * 1000),
            "request": "读书会登记",
            "summary": "本机自动验收",
            "engine": "manual",
            "output": {
                "type": "code",
                "html": "<!doctype html><html><body>读书会</body></html>",
            },
        }
        self.call(
            "/api/commits",
            "POST",
            {
                "id": project_id,
                "base": None,
                "name": "Kite verification",
                "revision": revision,
            },
        )
        self.call(
            project + "/review",
            "PATCH",
            {
                "revisionId": version,
                "key": "save",
                "checked": True,
            },
        )
        patch = {
            "base": 0,
            "clear": False,
            "changes": {"title": "借阅记录"},
            "operationId": str(uuid4()),
        }
        for _ in range(2):
            saved = self.call(project + "/state", "PATCH", patch)
            require(saved == {"version": 1}, "Write replay was not idempotent")
        self.call(
            project + "/state",
            "PATCH",
            {**patch, "changes": {"title": "stale"}},
            status=409,
        )
        return project, version

    def verify_fixture(self, project, version):
        result = self.call(project)
        require(result["checked"] == ["save"], "Review not persisted")
        require(result["versions"][0]["id"] == version, "Revision not persisted")
        state = {"title": "借阅记录"}
        require(
            self.call(project + "/state") == {"state": state, "version": 1},
            "State not persisted",
        )
        backup = self.call(project + "/backup")
        copy = self.call("/api/backups", "POST", backup, status=201)
        path = "/api/projects/" + copy["id"]
        require(
            path != project and self.call(path)["versions"][0]["id"] != version,
            "Backup shared IDs",
        )
        require(self.call(path + "/state")["state"] == state, "Backup lost state")
        print(
            "PASS  restart, revision, review, idempotent save, stale write rejection, independent backup"
        )


def check_docker(live):
    project = "kite-check-" + uuid4().hex[:12]
    port = free_port()
    conf = (
        os.environ.get("KITE_MODEL_FILE", "./.env.local") if live else "./.env.example"
    )
    require((ROOT / conf).is_file(), "Missing Docker model settings file")
    env = dict(os.environ, KITE_DOCKER_PORT=str(port), KITE_MODEL_FILE=conf)
    args = ["docker", "compose", "-p", project, "-f", "compose.yaml"]
    api = Client(port)
    try:
        run(*args, "up", "--build", "-d", "--wait", "--wait-timeout", "90", env=env)
        binding = run(*args, "port", "kite", str(port), env=env, capture=True)
        require(
            binding == f"{HOST}:{port}", "Port is not bound exclusively to loopback"
        )
        api.check_host(live)
        fixture = api.write_fixture()
        run(*args, "down", env=env)
        run(*args, "up", "--no-build", "-d", "--wait", "--wait-timeout", "90", env=env)
        api.verify_fixture(*fixture)
    finally:
        # This random Compose project belongs exclusively to this invocation.
        run(*args, "down", "--volumes", env=env)


@contextmanager
def serve_portable(folder, db, port):
    env = {
        k: v for k, v in os.environ.items() if not k.startswith(("OPENAI_", "KITE_"))
    }
    env.update(PORT=str(port), KITE_DATA_DIR=db)
    with subprocess.Popen(["node", "server/index.mjs"], cwd=folder, env=env) as server:
        try:
            limit = time.monotonic() + 15
            while time.monotonic() < limit and server.poll() is None:
                try:
                    socket.create_connection((HOST, port), timeout=0.5).close()
                except (ConnectionRefusedError, TimeoutError):
                    time.sleep(0.1)
                else:
                    break
            else:
                raise RuntimeError("Portable server did not start")
            yield
        finally:
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=10)


def check_portable(folder):
    if not folder:
        npm = shutil.which("npm")
        require(npm, "Install Node.js and npm first")
        run(npm, "run", "format:check")
        run(npm, "test")
        run(npm, "run", "build")
        result = run("node", "scripts/package-local.mjs", capture=True)
        folder = ROOT / result.split("Portable Kite: ")[-1].strip()
    else:
        folder = folder.resolve()
    for name in [".env", ".env.local", ".kite", "node_modules"]:
        require(
            not (folder / name).exists(),
            "Verify a new portable folder without private files",
        )
    port = free_port()
    api = Client(port)
    with TemporaryDirectory(prefix="kite-verify-") as db:
        with serve_portable(folder, db, port):
            api.check_host(False)
            fixture = api.write_fixture()
        with serve_portable(folder, db, port):
            api.verify_fixture(*fixture)
    print("PASS  portable server:", folder)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--docker",
        action="store_true",
        help="Build, test and recreate a disposable Compose deployment",
    )
    group.add_argument(
        "--portable", type=Path, help="Check an existing clean portable package"
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Send one synthetic model request (may cost credits)",
    )
    options = parser.parse_args()
    if options.live and not options.docker:
        parser.error("--live requires --docker")
    if options.docker:
        check_docker(options.live)
    else:
        check_portable(options.portable)
