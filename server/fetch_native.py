#!/usr/bin/env python3
"""Download and verify prebuilt libzzu C ABI v2 native binaries."""

from __future__ import annotations

import argparse
import hashlib
import os
import platform
import shutil
import sys
import tarfile
import urllib.request
from pathlib import Path

LIBZZU_VERSION = "v0.2.0"
RELEASE_BASE = f"https://github.com/Illustar0/libzzu/releases/download/{LIBZZU_VERSION}"

TARGETS = {
    "linux-x86_64": ("x86_64-unknown-linux-gnu", "libzzu.so"),
    "linux-aarch64": ("aarch64-unknown-linux-gnu", "libzzu.so"),
    "windows-x86_64": ("x86_64-pc-windows-msvc", "zzu.dll"),
    "darwin-aarch64": ("aarch64-apple-darwin", "libzzu.dylib"),
    "darwin-x86_64": ("x86_64-apple-darwin", "libzzu.dylib"),
}


def detect_target_key() -> str:
    sys_name = platform.system().lower()
    machine = platform.machine().lower()
    if machine in ("amd64", "x86_64"):
        arch = "x86_64"
    elif machine in ("arm64", "aarch64"):
        arch = "aarch64"
    else:
        raise RuntimeError(f"Unsupported architecture: {platform.machine()}")
    if sys_name not in ("linux", "windows", "darwin"):
        raise RuntimeError(f"Unsupported OS: {platform.system()}")
    key = f"{sys_name}-{arch}"
    if key not in TARGETS:
        raise RuntimeError(f"Unsupported target: {key}")
    return key


def download_file(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "yujian-zzu-backend/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp, dest.open("wb") as fp:
        shutil.copyfileobj(resp, fp)


def verify_sha256(archive_path: Path, expected_file: Path) -> None:
    expected_text = expected_file.read_text(encoding="utf-8").strip().split()[0].lower()
    actual = hashlib.sha256(archive_path.read_bytes()).hexdigest().lower()
    if actual != expected_text:
        raise RuntimeError(
            f"SHA-256 mismatch for {archive_path.name}: expected {expected_text}, got {actual}"
        )


def extract_library(archive_path: Path, lib_name: str, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    target_out = out_dir / lib_name
    with tarfile.open(archive_path, "r:gz") as tf:
        for member in tf.getmembers():
            if not member.isfile():
                continue
            if Path(member.name).name == lib_name:
                src = tf.extractfile(member)
                if src is None:
                    continue
                with src, target_out.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
                os.chmod(target_out, 0o755)
                return target_out
    raise FileNotFoundError(f"Library {lib_name} not found inside {archive_path}")


def ensure_native_lib(target_key: str | None = None, force: bool = False) -> Path:
    server_dir = Path(__file__).resolve().parent
    key = target_key or detect_target_key()
    triple, lib_name = TARGETS[key]
    native_dir = server_dir / "native" / triple
    lib_path = native_dir / lib_name
    if lib_path.exists() and not force:
        return lib_path

    archive_name = f"libzzu-{triple}.tar.gz"
    cache_dir = server_dir / "native" / "downloads"
    archive_path = cache_dir / archive_name
    sha_path = cache_dir / f"{archive_name}.sha256"

    if not archive_path.exists() or not sha_path.exists() or force:
        print(f"Downloading {archive_name} ({LIBZZU_VERSION})...")
        download_file(f"{RELEASE_BASE}/{archive_name}", archive_path)
        download_file(f"{RELEASE_BASE}/{archive_name}.sha256", sha_path)

    verify_sha256(archive_path, sha_path)
    extracted = extract_library(archive_path, lib_name, native_dir)
    print(f"Ready: {extracted}")
    return extracted


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch libzzu native library for backend proxy")
    parser.add_argument(
        "--target",
        choices=sorted(TARGETS.keys()),
        default=None,
        help="Target platform key (defaults to current host)",
    )
    parser.add_argument("--force", action="store_true", help="Re-download and re-extract")
    args = parser.parse_args()
    path = ensure_native_lib(args.target, force=args.force)
    print(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
