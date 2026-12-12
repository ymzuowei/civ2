#!/usr/bin/env python3
"""CIV2-T015: authenticated Public Demo must use logical media IDs, not AVI hashes."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class HostedStandaloneMediaTests(unittest.TestCase):
    def test_https_worker_pair_selects_standalone_before_legacy_avi_shadow(self):
        main = (ROOT / "src/web/main.js").read_text(encoding="utf-8")
        self.assertIn("hostedAudioPin(document,location.origin)", main)
        self.assertIn("const hostedStandalone = !!remoteMedia;", main)
        self.assertIn("const standaloneRequested = hostedStandalone || localStandalone;", main)
        self.assertIn("const automaticMedia = !standaloneRequested", main)
        self.assertIn("env.CIV2_T015_INDEPENDENT_MEDIA='1'", main)
        self.assertNotIn("const standaloneRequested = !window.civ2Test && ['localhost','127.0.0.1'].includes(location.hostname)", main)
        hosted = main.index("if(hostedStandalone){")
        legacy = main.index("else if(automaticMedia){")
        self.assertLess(hosted, legacy)

    def test_v4_audio_range_is_exact_and_hosted(self):
        pair = (ROOT / "src/web/council_local_pair.js").read_text(encoding="utf-8")
        self.assertIn("export function hostedAudioPin", pair)
        self.assertIn("hostedAudio?'/__civ2_hosted/v1/media-audio/'+hostedAudio.sha", pair)
        self.assertIn("X-Civ2-Media-Schema')!=='4'", pair)
        self.assertIn("verifiedMediaSha:remotePin.sha", pair)
        self.assertIn("redirect:'error'", pair)
        self.assertIn("credentials:'same-origin'", pair)

    def test_independent_directory_uses_logical_ids_and_pair_pins(self):
        media = (ROOT / "src/web/standalone_media.js").read_text(encoding="utf-8")
        self.assertIn("videoPin=STANDALONE_LOCAL_PACK", media)
        self.assertIn("videoSha===videoPin.sha", media)
        self.assertIn("head.videoPack?.sha256===videoPin.sha", media)
        self.assertIn("rows.get(id)", media)
        self.assertNotIn("sourceSha256", media)
        self.assertIn("LEGACY_FALLBACK_IDS", media)

    def test_converted_native_events_fail_closed_before_original_avi_open(self):
        video = (ROOT / "src/platform/video.c").read_text(encoding="utf-8")
        self.assertIn("getenv(\"CIV2_T015_INDEPENDENT_MEDIA\")", video)
        self.assertIn("modern_open", video)
        self.assertIn("if(status!=1) return AVIERR_FILEOPEN", video)
        self.assertIn("AVIFileOpenA", video)


if __name__ == "__main__":
    unittest.main()
