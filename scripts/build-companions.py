"""Rebuild the downloadable unpacked extension from reviewed sources."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
root = Path(__file__).resolve().parents[1]
out = root / 'dist/companions/cadence-browser.zip'
with ZipFile(out, 'w') as z:
    for p in sorted((root / 'companions/browser').iterdir()):
        if p.is_file():
            info = ZipInfo(p.name, (2026, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            z.writestr(info, p.read_bytes())

