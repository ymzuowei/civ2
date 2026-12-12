// SOURCE src/auto/spaceship.cpp spaceship_typewriter_copy_char
#include <cassert>
#include <cstring>
#include "utf8.h"

int plat_text_utf8 = 1;
#include "production.inc"

int main()
{
    unsigned char out[6];

    // ASCII and mixed text: one ASCII byte, then one complete Chinese code point.
    const unsigned char mixed[] = "A\xe4\xb8\xad" "B";
    assert(spaceship_typewriter_copy_char(mixed, 0, out, sizeof out) == 1);
    assert(std::strcmp((const char *)out, "A") == 0);
    assert(spaceship_typewriter_copy_char(mixed, 1, out, sizeof out) == 3);
    assert(std::memcmp(out, "\xe4\xb8\xad", 3) == 0 && out[3] == 0);
    assert(spaceship_typewriter_copy_char(mixed, 4, out, sizeof out) == 1);
    assert(std::strcmp((const char *)out, "B") == 0);

    // Traditional/Simplified Chinese characters (3 bytes) and a 4-byte code point.
    const unsigned char cjk[] = "\xe6\x8e\xa8\xe8\xbf\x9b\xf0\x9f\x9a\x80";
    assert(spaceship_typewriter_copy_char(cjk, 0, out, sizeof out) == 3);
    assert(std::memcmp(out, "\xe6\x8e\xa8", 3) == 0 && out[3] == 0);
    assert(spaceship_typewriter_copy_char(cjk, 6, out, sizeof out) == 4);
    assert(std::memcmp(out, "\xf0\x9f\x9a\x80", 4) == 0 && out[4] == 0);

    // Escaped UTF-8 characters include U8_ESC plus the complete code point.
    const unsigned char escaped[] = {U8_ESC, 0xf0, 0x9f, 0x9a, 0x80, 0};
    assert(spaceship_typewriter_copy_char(escaped, 0, out, sizeof out) == 5);
    assert(std::memcmp(out, escaped, 5) == 0 && out[5] == 0);

    // Legacy code pages deliberately retain the original one-byte cadence.
    plat_text_utf8 = 0;
    assert(spaceship_typewriter_copy_char(cjk, 0, out, sizeof out) == 1);
    assert(out[0] == 0xe6 && out[1] == 0);

    // Invalid/truncated sequences are advanced safely one byte at a time.
    plat_text_utf8 = 1;
    const unsigned char broken[] = {0xe4, 0xb8, 0};
    assert(spaceship_typewriter_copy_char(broken, 0, out, sizeof out) == 1);
    assert(out[0] == 0xe4 && out[1] == 0);

    // An undersized destination must not emit a partial UTF-8 character.
    assert(spaceship_typewriter_copy_char(cjk, 0, out, 3) == 0);
    assert(out[0] == 0);
    assert(spaceship_typewriter_copy_char(mixed, 5, out, sizeof out) == 0);
    assert(out[0] == 0);
    return 0;
}
