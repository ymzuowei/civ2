// SOURCE src/auto/pedia.cpp pedia_left_link_right
#include <cassert>
#include "utf8.h"

int plat_text_utf8 = 1;
enum { IMP_COUNT = 67, engineering = 1 };
static struct { int preq; } improvements[IMP_COUNT];
#include "production.inc"

int main()
{
    // Engineering, default 640px page. 可建造 plus colon and space is 74px.
    // The 36px icon puts the link at 129. Nine 21px glyphs need 189px.
    const int left = 129, desired = left + 189 + 5;
    improvements[47].preq = engineering;
    assert(pedia_left_link_right(47, engineering, desired, 310, 630) == 323);
    assert(pedia_left_link_right(47, engineering, 300, 310, 630) == 300);
    assert(pedia_left_link_right(47, engineering, 700, 310, 630) == 630);

    // Non-adjacent matching entries still occupy the right column.
    improvements[66].preq = engineering;
    assert(pedia_left_link_right(47, engineering, desired, 310, 630) == 310);
    const char name[] = u8"理查王的十字军东征";
    assert(u8_prev(name, sizeof(name) - 1) == 24);
    plat_text_utf8 = 0;
    improvements[66].preq = 0;
    assert(pedia_left_link_right(47, engineering, desired, 310, 630) == 310);
    assert(u8_prev("abc", 3) == 2);
    return 0;
}
