#!/usr/bin/env python3
"""Static contract tests for the isolated Native HRLD/ZMSK integration."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
video = (ROOT / "src/platform/video.c").read_text(encoding="utf-8")
diplomacy = (ROOT / "src/auto/diplomacy.cpp").read_text(encoding="utf-8")
host_h = (ROOT / "src/host/host.h").read_text(encoding="utf-8")
host_sdl = (ROOT / "src/host/host_sdl.c").read_text(encoding="utf-8")
host_js = (ROOT / "src/web/host.js").read_text(encoding="utf-8")
player = (ROOT / "src/web/standalone_media.js").read_text(encoding="utf-8")
hrld = (ROOT / "src/web/hrld_media.js").read_text(encoding="utf-8")
main = (ROOT / "src/web/main.js").read_text(encoding="utf-8")
build = (ROOT / "tools/build_web.py").read_text(encoding="utf-8")

ids = (
    "HRLDAME HRLDAZT HRLDBAB HRLDCAR HRLDCEL HRLDCHI HRLDEGY HRLDENG "
    "HRLDFRE HRLDGER HRLDGRE HRLDIND HRLDJAP HRLDMON HRLDPER HRLDROM "
    "HRLDRUS HRLDSIO HRLDSPA HRLDVIK HRLDZUL"
).split()
for logical_id in ids:
    assert logical_id in video and logical_id in diplomacy, logical_id

# Existing T015 three-argument frame ABI remains unchanged.
assert "host_modern_frame)(uint32_t frame, void *rgba, uint32_t bytes);" in host_h
assert "host_modern_frame(rd32(d->lpSrc),c->render_pixels,(uint32_t)bytes)" in video
# HRLD uses a separate three-argument paired-frame import.
assert "host_hrld_frame)(uint32_t frame, void *rgba, void *mask);" in host_h
assert "w2c_host_host_hrld_frame(uint32_t frame, void *rgba, void *mask)" in host_sdl
assert "host_hrld_frame(rd32(d->lpSrc),c->render_pixels,c->render_mask)" in video
assert "host_hrld_frame: (frame,rgbaPtr,maskPtr)" in host_js
assert "wasm32Bytes(memory,maskPtr,maskBytes).set(result.mask)" in host_js

# HRLD virtual admission is strict, opt-in and fail-closed.
assert 'getenv("CIV2_T027_HRLD_MEDIA")' in video
assert 'getenv("CIV2_T027_HRLD_MEDIA")' in diplomacy
assert "if(c->modern_mask&&status!=3)return ICERR_ERROR;" in video
assert "return hrld_id(id) ? AVIERR_FILEOPEN : AVIERR_NODATA;" in video
assert "if(hrld_id(modern_id))" in video and "if(!f)" in video
assert "hrld_leader_media_id((const char *)file_stem)" in diplomacy

# The separate mask plane is 1=transparent and never encoded in RGBA alpha.
assert "fr.mask=c->render_mask" in video
assert "fr->mask[(size_t)sy * fr->width + sx]" in video
assert "if (!fr->mask || !fr->mask[(size_t)y * fr->width + x])" in video
assert "maskFormat:\"ZMSK\"" in hrld
assert "return mask?{rgba,mask}:{rgba};" in player
assert "const HRLD_SET=new Set(HRLD_IDS);" in player
assert "CIV2_T027_HRLD_MEDIA='1'" in main
assert "hrld_media.js" in build

print("CIV2_T027_HRLD_NATIVE_MASK_CONTRACT=PASS")
