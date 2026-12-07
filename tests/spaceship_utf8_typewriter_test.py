from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "src/auto/spaceship.cpp").read_text(encoding="utf-8")


class SpaceshipUtf8TypewriterTests(unittest.TestCase):
    def test_typewriter_uses_the_production_character_copy_helper(self):
        start = SOURCE.index("uint SpaceshipWindow::type_char(int allow_skip)")
        end = SOURCE.index("/* 004d53ab", start)
        body = SOURCE[start:end]
        self.assertIn("spaceship_typewriter_copy_char(stats_text,type_index,char_buf", body)
        self.assertIn("type_index += char_len", body)
        self.assertIn("char_buf[6]", body)
        self.assertNotIn("char_buf[0] = stats_text[type_index]", body)

    def test_copy_helper_uses_shared_utf8_decoder_and_never_splits_on_capacity(self):
        start = SOURCE.index("static int spaceship_typewriter_copy_char(")
        end = SOURCE.index("/* 004d4fd1 auto */", start)
        helper = SOURCE[start:end]
        self.assertIn("u8_len_at((const char *)text,-1,index)", helper)
        self.assertIn("char_len >= capacity", helper)
        self.assertIn("char_buf[char_len] = 0", helper)

    def test_shared_decoder_preserves_legacy_and_escaped_character_contract(self):
        header = (ROOT / "src/include/utf8.h").read_text(encoding="utf-8")
        self.assertIn("static inline int u8_len_at", header)
        self.assertIn("if (plat_text_utf8 &&", header)
        self.assertIn("u8_escaped_len", header)


if __name__ == "__main__":
    unittest.main()
