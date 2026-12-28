#!/usr/bin/env python3
"""Get the Stockfish binary that ships with the app.

    python3 scripts/fetch_stockfish.py                      desktop build for this machine
    python3 scripts/fetch_stockfish.py --android CXX OUT    arm64 build with the NDK compiler
"""
import hashlib
import io
import os
import pathlib
import platform
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SF_DIR = ROOT / "src-tauri" / "resources" / "stockfish"

# Lichess's Stockfish with a ~1 MB net; official releases only ship the full-size one
LITE_REPO = "https://github.com/lichess-org/dart-multistockfish"
LITE_COMMIT = "94b39d644267e0c5599569d8f7a0dae37d3f2c9f"
LITE_SOURCES = "pkgs/multistockfish_light/ios/multistockfish_light/Sources/multistockfish_light"
LITE_NET = "nn-61e7af4bb97d.nnue"
LITE_NET_SHA256 = "61e7af4bb97d51eeeb25d322916f86513b5cd3a827ce189c98c6e31946f99e5b"


def get(url):
    print(f"GET {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "chess-insights-build"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read()


def build_lite(cxx, out, arm, extra=()):
    with tempfile.TemporaryDirectory() as tmp:
        work = pathlib.Path(tmp)
        git = ["git", "-C", str(work)]
        subprocess.run(git + ["init", "-q"], check=True)
        subprocess.run(git + ["fetch", "-q", "--depth", "1", LITE_REPO, LITE_COMMIT], check=True)
        subprocess.run(git + ["checkout", "-q", "FETCH_HEAD"], check=True)

        net = get(f"https://tests.stockfishchess.org/api/nn/{LITE_NET}")
        if hashlib.sha256(net).hexdigest() != LITE_NET_SHA256:
            sys.exit(f"checksum mismatch for {LITE_NET}")
        # incbin looks for the net in the compiler's working directory
        (work / LITE_NET).write_bytes(net)

        root = work / LITE_SOURCES
        engine = root / "StockfishLight" / "src"
        sources = [str(p) for p in engine.rglob("*.cpp") if "universal" not in p.parts]
        simd = ["-DUSE_NEON=8"] if arm else ["-msse4.1", "-mpopcnt", "-DUSE_SSE41", "-DUSE_SSSE3", "-DUSE_SSE2"]
        out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [cxx, "-std=c++17", "-O3", "-DNDEBUG", "-DIS_64BIT", "-DUSE_POPCNT", "-DUSE_PTHREADS", "-pthread",
             *simd, *extra, *sources, str(root / "sfio.cpp"), "-o", str(out.resolve())],
            cwd=work, check=True,
        )


def fetch_windows(out, arm):
    tag = os.environ.get("STOCKFISH_TAG")
    base = f"releases/download/{tag}" if tag else "releases/latest/download"
    name = f"stockfish-windows-{'arm64' if arm else 'x86-64'}-universal"
    data = get(f"https://github.com/official-stockfish/Stockfish/{base}/{name}.zip")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        engines = [i for i in z.infolist()
                   if pathlib.PurePosixPath(i.filename).name.lower().startswith("stockfish")
                   and i.filename.lower().endswith(".exe")]
        if not engines:
            sys.exit(f"no Stockfish executable in {name}.zip")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(z.read(max(engines, key=lambda i: i.file_size)))


def main():
    args = sys.argv[1:]
    arm = platform.machine().lower() in ("arm64", "aarch64")
    if args[:1] == ["--android"] and len(args) == 3:
        out = pathlib.Path(args[2])
        # static libc++ keeps it a single file; 16k pages for Android 15
        build_lite(args[1], out, True, ["-static-libstdc++", "-Wl,-z,max-page-size=16384"])
    elif args:
        sys.exit(__doc__)
    elif platform.system() == "Linux":
        out = SF_DIR / "stockfish"
        build_lite("g++", out, arm)
    elif platform.system() == "Windows":
        out = SF_DIR / "stockfish.exe"
        fetch_windows(out, arm)
    else:
        sys.exit(f"no Stockfish build wired up for {platform.system()}")
    print(f"stockfish: {out}")


if __name__ == "__main__":
    main()
