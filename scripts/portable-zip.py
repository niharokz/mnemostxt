#!/usr/bin/env python3
"""Packs the portable Windows app: mnemostxt.exe and an empty portable.txt.

  python3 scripts/portable-zip.py path/to/mnemostxt.exe out.zip

The exe is the one the Windows build already made; nothing is compiled here.
"""
import sys
import zipfile
from pathlib import Path

exe, out = Path(sys.argv[1]), Path(sys.argv[2])
if exe.read_bytes()[:2] != b"MZ":
    sys.exit(f"{exe} is not a Windows program")
out.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    z.write(exe, "mnemostxt.exe")
    z.writestr("portable.txt", "")
with zipfile.ZipFile(out) as z:
    if z.testzip() or z.namelist() != ["mnemostxt.exe", "portable.txt"]:
        sys.exit(f"{out} is damaged")
print(f"{out}: {out.stat().st_size // 1024} KB")
