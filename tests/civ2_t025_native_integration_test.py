"""Focused Native T015 + T025 integration contracts; no unrelated feature assertions."""
from pathlib import Path
import unittest
import os

NATIVE_ONLY = os.environ.get("CIV2_NATIVE_ONLY") == "1"

ROOT = Path(__file__).resolve().parents[1]

def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


class T025NativeIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.video = read("src/platform/video.c")
        cls.sound = read("src/auto/sound.cpp")
        cls.header = read("src/host/host.h")
        cls.host = "" if NATIVE_ONLY else read("src/web/host.js")
        cls.main = "" if NATIVE_ONLY else read("src/web/main.js")
        cls.build = read("tools/build_web.py")
        cls.trial = "" if NATIVE_ONLY else read("src/web/council_native_trial.js")
        cls.bridge = "" if NATIVE_ONLY else read("src/web/council_host_bridge.js")
        cls.ranges = "" if NATIVE_ONLY else read("src/web/council_range_provider.js")
        cls.pair = "" if NATIVE_ONLY else read("src/web/council_local_pair.js")
        cls.iv41 = read("src/third_party/indeo4/iv41.c")
        cls.iv41_h = read("src/third_party/indeo4/iv41.h")
        cls.ivi = read("src/third_party/indeo4/ivi.c")
        cls.ivi_h = read("src/third_party/indeo4/ivi.h")

    def test_shadow_is_scheduled_only_after_successful_legacy_decode(self):
        body = self.sound.split("int __cdecl avi_decode_frame", 1)[1].split("\n}", 1)[0]
        legacy = body.index("result = avi_ic_decompress_ex(")
        shadow = body.index("plat_council_shadow_frame(")
        self.assertGreater(shadow, legacy)
        self.assertIn("result == 0 && decode_flags == 0 && player->transparent == 0", body)
        self.assertIn("plat_council_render_begin(", body)
        self.assertIn("plat_council_render_end();", body)

    def test_t015_and_t025_native_abis_coexist(self):
        for name in ("host_modern_open", "host_modern_close", "host_modern_audio", "host_modern_frame",
                     "host_council_open", "host_council_frame", "host_council_close", "host_council_take"):
            self.assertIn(name, self.header)
            if not NATIVE_ONLY:
                self.assertIn(name, self.host)
        self.assertIn("host_modern_frame", self.video)
        self.assertIn("host_council_open(a->data", self.video)
        self.assertIn("host_council_frame(frame, last", self.video)
        self.assertIn("host_council_take(render_frame", self.video)
        self.assertIn("if (a->council_trial) media_trial_close(a);", self.video)

    @unittest.skipIf(NATIVE_ONLY, "Combined Web qualification")
    def test_owner_local_shadow_does_not_change_default_startup(self):
        self.assertIn("query.get('councilShadow') === '1'", self.main)
        self.assertRegex(self.main, r"\['localhost',\s*'127\.0\.0\.1'\]\.includes\(location\.hostname\)")
        self.assertIn("!window.civ2Test", self.main)
        self.assertIn("chooseLocalCouncilShadow", self.main)
        self.assertIn("chooseLocalMediaPack", self.main)
        self.assertRegex(self.main, r"query\.get\('mediaPack'\)\s*===\s*'3'")
        self.assertIn("CIV2_T025_EXTENDED_MEDIA", self.main)
        self.assertIn("CIV2_T025_COUNCIL_SHADOW", self.main)
        self.assertIn("CIV2_T015_INDEPENDENT_MEDIA", self.main)
        self.assertIn("selected_council_name(base)", self.video)
        self.assertIn("trial_extra_name(base)) return 0", self.video)

    @unittest.skipIf(NATIVE_ONLY, "Combined Web qualification")
    def test_sparse_mapping_and_bounded_latest_frame_scheduler(self):
        for token in ("validateSparseSlots", "sparseSourceMatches", "slotToPicture"):
            self.assertIn(token, self.trial)
        for token in ("queued=null", "pumping=false", "counters.dropped++", "void pump()"):
            self.assertIn(token, self.trial)
        for token in ("MAX_FRAMES=16", "MAX_RGBA_ESTIMATE=16*1024*1024",
                      "frame.close()", "payload=null", "samples.length=0"):
            self.assertIn(token, self.ranges)
        self.assertIn("chooseLocalCouncilShadow", self.pair)
        self.assertIn("verifyCouncilShadowPair", self.pair)

    def test_visible_render_preserves_original_transparency(self):
        self.assertIn("fr->mask || fr->has_transparency", self.video)
        self.assertIn("draw_council_ready", self.video)
        self.assertIn("render_scope", self.video)
        self.assertIn("CIV2_T025_COUNCIL_RENDER", self.video)
        if not NATIVE_ONLY:
            self.assertRegex(self.main, r"query\.get\('councilRender'\)\s*===\s*'1'")
            self.assertIn("CIV2_T025_COUNCIL_STATE_ONLY", self.main)

    def test_state_only_elision_keeps_reference_decode_order(self):
        self.assertIn("iv41_decode_opaque_state", self.iv41)
        self.assertIn("iv41_decode_opaque_state", self.iv41_h)
        self.assertIn("civ2_output_width, civ2_output_height, civ2_output_elided", self.ivi_h)
        body = self.ivi.split("int ff_ivi_decode_frame", 1)[1]
        elide = body.index("ctx->civ2_output_elided = 1")
        self.assertLess(body.index("ctx->switch_buffers(ctx)"), elide)
        self.assertLess(body.index("decode_band(ctx"), elide)
        self.assertLess(body.index("ff_set_dimensions"), elide)
        self.assertLess(elide, body.index("ff_get_buffer"))

    def test_web_build_includes_both_runtime_paths(self):
        for name in ("council_local_pair.js", "council_frame_provider.js", "opening_native.js",
                     "opening_trial.js", "standalone_media.js", "council_host_bridge.js",
                     "council_native_trial.js", "council_range_provider.js"):
            self.assertIn(name, self.build)


if __name__ == "__main__":
    unittest.main()
