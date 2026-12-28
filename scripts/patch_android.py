#!/usr/bin/env python3
"""Run after `cargo tauri android init` and `cargo tauri icon`.

usage: patch_android.py path/to/libstockfish.so
"""
import pathlib
import re
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / "src-tauri" / "gen" / "android" / "app"


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    engine = pathlib.Path(sys.argv[1])
    if not engine.is_file():
        sys.exit(f"missing {engine}")
    if not APP.is_dir():
        sys.exit(f"{APP} not found - run `cargo tauri android init` first")

    dest = APP / "src" / "main" / "jniLibs" / "arm64-v8a"
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copy2(engine, dest / "libstockfish.so")

    # the engine is run as a process, so it has to be unpacked from the APK
    gradle = APP / "build.gradle.kts"
    text = gradle.read_text()
    if "useLegacyPackaging" not in text:
        text, n = re.subn(
            r"^android\s*\{[ \t]*$",
            "android {\n    packaging {\n        jniLibs.useLegacyPackaging = true\n    }",
            text, count=1, flags=re.MULTILINE,
        )
        if n != 1:
            sys.exit("could not find the `android {` block in build.gradle.kts")
        gradle.write_text(text)

    # the UI is always dark, so force light system bar icons
    call = (
        "super.onCreate(savedInstanceState)\n"
        "    androidx.core.view.WindowInsetsControllerCompat(window, window.decorView).run {\n"
        "      isAppearanceLightStatusBars = false\n"
        "      isAppearanceLightNavigationBars = false\n"
        "    }"
    )
    for activity in (APP / "src" / "main" / "java").rglob("MainActivity.kt"):
        kt = activity.read_text()
        if "WindowInsetsControllerCompat" not in kt:
            if "super.onCreate(savedInstanceState)" not in kt:
                sys.exit(f"no onCreate to patch in {activity}")
            activity.write_text(kt.replace("super.onCreate(savedInstanceState)", call, 1))


if __name__ == "__main__":
    main()
