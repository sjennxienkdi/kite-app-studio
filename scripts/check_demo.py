"""Compare the public static demo with the exact browser-only release."""

import argparse
import hashlib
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "origin", nargs="?", default="https://kite-app-studio.up.railway.app"
    )
    base = parser.parse_args().origin.rstrip("/")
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
