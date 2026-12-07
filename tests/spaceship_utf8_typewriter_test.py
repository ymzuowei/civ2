from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "src/auto/spaceship.cpp").read_text(encoding="utf-8")


class SpaceshipUtf8TypewriterTests(unittest.TestCase):
    def test_typewriter_uses_shared_utf8_character_length(self):
        match = re.search(
            r"uint SpaceshipWindow::type_char\\(int allow_skip\\)(.*?)"
            r"/\\* 004d53ab",
            SOURCE,
            re.S,
        )
        self.assertIsNotNone(match, "SpaceshipWindow::type_char source not found")
        body = match.group(1)
        self.assertIn("u8_len_at((const char *)stats_text,-1,type_index)", body)
        self.assertIn("char_buf[6]", body)
        self.assertIn("char_buf[char_len] = 0", body)
        self.assertIn("type_index += char_len", body)
        self.assertNotRegex(body, r"(?m)^\\s*type_index\\+\\+;")

    def test_legacy_and_utf8_modes_share_the_existing_decoder_contract(self):
        header = (ROOT / "src/include/utf8.h").read_text(encoding="utf-8")
        self.assertIn("static inline int u8_len_at", header)
        self.assertIn("if (!plat_text_utf8", header)
        self.assertIn("u8_escaped_len", header)


if __name__ == "__main__":
    unittest.main()
