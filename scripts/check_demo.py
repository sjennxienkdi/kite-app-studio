"""Compare the public site with this build. Optionally check relay connectivity, without inference."""

import argparse
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

SITE = Path(__file__).resolve().parents[1] / "outputs/railway/site"


def verify(origin: str) -> None:
    files = {
        path.relative_to(SITE).as_posix(): path
        for path in SITE.rglob("*")
        if path.is_file() and path.name != "_headers"
    }
    if "index.html" not in files or "model/worker.mjs" not in files:
        raise SystemExit("Run npm run build:demo first.")

    def check(name: str) -> None:
        path = "" if name == "index.html" else name
        source = files[name].read_bytes()
        for attempt in range(3):
            try:
                request = Request(
                    origin + "/" + path, headers={"Accept-Encoding": "identity"}
                )
                with urlopen(request, timeout=25) as response:
                    if response.geturl() != request.full_url:
                        raise ValueError(f"{name}: unexpected redirect")
                    data = response.read(len(source) + 1)
                    mime = response.headers.get_content_type()
                    if name.endswith((".js", ".mjs")) and mime not in (
                        "application/javascript",
                        "text/javascript",
                    ):
                        raise ValueError(f"{name}: wrong JavaScript MIME type {mime}")
                    if name.endswith(".css") and mime != "text/css":
                        raise ValueError(f"{name}: wrong stylesheet MIME type {mime}")
                    csp = response.headers.get("Content-Security-Policy", "")
                    if name == "index.html" and "frame-ancestors 'none'" not in csp:
                        raise ValueError("Missing demo response headers")
                    if name == "index.html":
                        rules = (SITE / "_headers").read_text(encoding="utf8")
                        expected = rules.split("Content-Security-Policy: ", 1)[
                            1
                        ].strip()
                        if expected != csp:
                            raise ValueError("Unexpected online connection policy")
            except HTTPError as error:
                if name == "404.html" and error.code == 404:
                    data = error.read(len(source) + 1)
                elif error.code >= 500 and attempt < 2:
                    time.sleep(1 + attempt)
                    continue
                else:
                    raise ValueError(f"{name}: HTTP {error.code}") from error
            except (URLError, TimeoutError, ConnectionError):
                if attempt == 2:
                    raise
                time.sleep(1 + attempt)
                continue
            if hashlib.sha256(data).digest() != hashlib.sha256(source).digest():
                raise ValueError(f"{name}: content differs from this build")
            return

    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {name: pool.submit(check, name) for name in files}
        failures = [
            f"{name}: {job.exception()}"
            for name, job in jobs.items()
            if job.exception()
        ]
    if failures:
        raise SystemExit("\n".join(failures))
    print(f"Verified {len(files)} public assets, MIME types and response headers.")


def check_relay(origin: str) -> None:
    rules = (SITE / "_headers").read_text(encoding="utf8")
    target = re.search(
        r"connect-src 'self' (https://[a-z0-9-]+\.up\.railway\.app);", rules
    )
    if not target:
        raise SystemExit("This static build has no online relay.")
    base = target.group(1)

    def request(path: str, method: str) -> None:
        headers = {"Origin": origin}
        if method == "OPTIONS":
            headers.update(
                {
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "accept,content-type,x-kite-demo",
                }
            )
        req = Request(base + path, headers=headers, method=method)
        with urlopen(req, timeout=20) as response:
            if (
                response.geturl() != req.full_url
                or response.headers.get("Access-Control-Allow-Origin") != origin
                or response.headers.get("Cache-Control") != "no-store"
            ):
                raise ValueError(f"{path}: origin or cache policy mismatch")
            if method == "OPTIONS":
                methods = response.headers.get("Access-Control-Allow-Methods", "")
                allowed = {
                    h.strip().lower()
                    for h in response.headers.get(
                        "Access-Control-Allow-Headers", ""
                    ).split(",")
                }
                if (
                    response.status != 204
                    or "POST" not in methods
                    or not {"accept", "content-type", "x-kite-demo"}.issubset(allowed)
                ):
                    raise ValueError(f"{path}: preflight rejected")
            else:
                result = json.loads(response.read(4096))
                records = result.get("models")
                if (
                    result.get("state") != "online"
                    or not isinstance(records, list)
                    or not 1 <= len(records) <= 5
                ):
                    raise ValueError(
                        "No ready online models. Check the local connector and available quota."
                    )
                print(f"Relay ready with {len(records)} model(s).")

    request("/status", "GET")
    request("/session", "OPTIONS")
    request("/generate", "OPTIONS")
    request("/continue", "OPTIONS")
    print(
        "Verified cross-origin preflights without requesting a ticket or running a model."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "origin", nargs="?", default="https://kite-app-studio.up.railway.app"
    )
    parser.add_argument(
        "--relay",
        action="store_true",
        help="Check model readiness and cross-origin preflights",
    )
    opts = parser.parse_args()
    base = opts.origin.rstrip("/")
    url = urlsplit(base)
    if (
        url.scheme != "https"
        or not url.hostname
        or url.username
        or url.password
        or url.path
        or url.query
        or url.fragment
    ):
        parser.error("Expected an HTTPS origin")
    verify(base)
    if opts.relay:
        check_relay(base)
