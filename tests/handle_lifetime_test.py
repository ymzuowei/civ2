"""Run the shared platform regression with a section-GC C compiler (Linux)."""
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    exe = Path(tmp) / "handles"
    subprocess.run([
        *shlex.split(os.environ.get("CC", "cc")), "-O2", "-ffunction-sections",
        "-fdata-sections", "-Wl,--gc-sections", "-DCIV2_EXTRAS_H",
        "-Wno-int-conversion", "-Wno-incompatible-pointer-types",
        "-Isrc/platform", "-Isrc", "tests/handle_lifetime.c", "src/platform/util.c",
        "src/platform/gdi.c", "src/platform/resources.c", "-o", str(exe)
    ], cwd=root, check=True)
    env = {k: v for k, v in os.environ.items() if k not in ("CIV2_SCRIPT", "CIV2_HOOK_LOG")}
    subprocess.run([exe], cwd=tmp, env=env, check=True)
    run = subprocess.run([exe, "fatal"], cwd=tmp, env=env, stdout=subprocess.PIPE,
                         stderr=subprocess.STDOUT, text=True)
    assert run.returncode == 1, run.stdout
    assert "handles requested=2" in run.stdout
    assert "0 8191 8191 8191 0 1" in run.stdout
    assert run.stdout.index("11 8191 8191 8191 0 1") < run.stdout.index("snapshot before modal")
    assert "out of handles" in run.stdout
