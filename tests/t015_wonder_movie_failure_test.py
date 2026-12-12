"""T015 Wonder movie failures are surfaced without disturbing successful playback."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class WonderMovieFailureTests(unittest.TestCase):
    def test_non_vfw_open_failures_show_a_game_message(self):
        src = (ROOT / "src/auto/city_view.cpp").read_text(encoding="utf-8")
        play = src.split("void WonderMovieWindow::play()", 1)[1].split("void WonderMovieWindow::draw_caption()", 1)[0]
        self.assertIn('popup_game("The wonder movie could not be opened.");', play)
        self.assertLess(play.index("open_result ="), play.index("The wonder movie could not be opened."))
        self.assertLess(play.index("if (open_result == 0)"), play.index("The wonder movie could not be opened."))
        self.assertIn("run_modal_loop()", play)
        self.assertIn("set_end_callback(wonder_movie_on_video_end)", play)

    def test_three_known_exceptions_remain_explicit_legacy_only_ids(self):
        src = (ROOT / "src/platform/video.c").read_text(encoding="utf-8")
        self.assertIn("base[6]!='2' || base[7]<='7'", src)
        self.assertIn('status==2) return AVIERR_NODATA; /* known non-converted clip: legacy only */', src)


if __name__ == "__main__":
    unittest.main()
