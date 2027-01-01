"""Build the runtime and assemble a self-contained Linux x64 Docker starter."""

import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import mkdtemp
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "outputs"


def docker(*args, capture=False):
    result = subprocess.run(
        ["docker", *args],
        cwd=ROOT,
        check=True,
        stdout=subprocess.PIPE if capture else None,
        text=True,
        encoding="utf-8",
    )
    if capture:
        return result.stdout.strip()


def main():
    docker("compose", "build", "kite")
    image = docker("compose", "config", "--images", capture=True)
    info = json.loads(docker("image", "inspect", image, capture=True))[0]
    if (info["Os"], info["Architecture"]) != ("linux", "amd64"):
        raise SystemExit(
            "This offline bundle targets Linux x64. Use Compose directly for other platforms."
        )
    if info["Config"]["User"] != "node" or any(
        var.startswith(("OPENAI_", "KITE_MODELS=")) for var in info["Config"]["Env"]
    ):
        raise SystemExit("Unexpected runtime image configuration.")
    OUT.mkdir(exist_ok=True)
    work = Path(mkdtemp(prefix="docker-", dir=OUT))
    folder = work / "Kite-Docker"
    folder.mkdir()
    # Package only the application image and these files. Never save a running
    # container, its secret mount, a user's local directory or a database volume.
    archive = folder / "kite-studio-linux-amd64.tar"
    docker("image", "save", "--platform", "linux/amd64", "-o", str(archive), image)
    for name in (
        "compose.yaml",
        "compose.linux.yaml",
        ".env.example",
        "start-docker.cmd",
        "stop-docker.cmd",
    ):
        shutil.copyfile(ROOT / name, folder / name)
    shutil.copyfile(ROOT / "scripts/docker-offline.md", folder / "README.md")
    with archive.open("rb") as data:
        checksum = hashlib.file_digest(data, "sha256").hexdigest()
    (folder / "SHA256SUMS").write_text(
        f"{checksum}  {archive.name}\n", encoding="ascii", newline="\n"
    )
    output = work / "Kite-Docker.zip"
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as zipfile:
        for item in sorted(folder.iterdir()):
            zipfile.write(item, item.relative_to(work))
    print("Offline bundle:", output.relative_to(ROOT))


if __name__ == "__main__":
    main()
