/* Run in an empty scratch directory. Link util.c, resources.c and gdi.c
 * with -O2 -ffunction-sections -fdata-sections -Wl,--gc-sections.
 * Include window.c to exercise its private storage destructor without a GUI. */
#include "../src/platform/window.c"
#undef NDEBUG
#include <assert.h>

enum { cycles = 20000 };
int msg_count, hd_on;
static ObjType expected;
unsigned long long vclock_us;
void plat_text_begin(void) {}
void timers_window_destroyed(HWND h) {}
void msg_window_destroyed(HWND h) {}
void hd_bitmap_free(Bitmap *b) {}
LRESULT wnd_send(Window *w, UINT m, WPARAM a, LPARAM b) { return 0; }
void plat_host_path(const char *s, char *out, size_t n, int create) { snprintf(out, n, "%s", s); }
int host_message_box(int icon, const char *title, const char *text, int n,
                     const char *const *labels, const int *ids, int enter, int escape)
{
    assert(plat_diag_handles(0, OBJ_FATAL));
    assert(plat_diag_handles(0, OBJ_LIVE) == 8191);
    if (expected) {
        assert(plat_diag_handles(0, OBJ_EXHAUSTED_TYPE) == expected);
        assert(plat_diag_handles(OBJ_MEM, OBJ_LIVE) == 8191);
        assert(plat_diag_handles(0, OBJ_STOCK) == 1);
    }
    puts("snapshot before modal");
    return 1;
}

static void put32(unsigned char *p, unsigned v)
{
    int i;
    for (i = 0; i < 4; i++) p[i] = v >> (8*i);
}

static void fixture(void)
{
    unsigned char pe[640] = {'M','Z'}, *sec = pe + 0x138, *dir = pe + 512;
    FILE *f = fopen("handles.dll", "wbx");
    int i;
    assert(f);
    pe[60] = 64;
    memcpy(pe + 64, "PE", 2);
    pe[70] = 1;
    pe[84] = 224;
    put32(pe + 64 + 24 + 112, 4096);
    put32(sec + 8, 128);
    put32(sec + 12, 4096);
    put32(sec + 20, 512);
    for (i = 0; i < 3; i++, dir += 24) {
        dir[14] = 1;
        dir[16] = i + 1;
        put32(dir + 20, (i == 2 ? 0 : 0x80000000u) | (24*(i+1)));
    }
    put32(dir, 4096 + 96);
    put32(dir + 4, 4);
    memcpy(dir + 24, "test", 4);
    assert(fwrite(pe, 1, sizeof pe, f) == sizeof pe);
    assert(!fclose(f));
}

static void resources(int probe)
{
    int i;
    HMODULE m;
    HRSRC first;
    fixture();
    m = LoadLibraryA("handles.dll");
    first = FindResourceA(m, "#2", "#1");
    assert(first && !FindResourceA(m, "#9", "#1"));
    for (i = 0; i < cycles; i++) {
        HRSRC r = FindResourceA(m, MAKEINTRESOURCEA(2), MAKEINTRESOURCEA(1));
        HGLOBAL g = LoadResource(m, r);
        assert(g && SizeofResource(m, r) == 4);
        assert(!FreeResource(g) && !memcmp(LockResource(g), "test", 4));
        if (!probe) assert(first == r && plat_diag_handles(OBJ_RSRC, OBJ_LIVE) == 1);
    }
    for (i = 0; i < cycles; i++) {
        HMODULE other = LoadLibraryA("handles.dll");
        HRSRC r = FindResourceA(other, "#2", "#1");
        assert(r && r != first && FreeLibrary(other));
        assert(!LockResource(r) && !SizeofResource(other, r));
        assert(!memcmp(LockResource(first), "test", 4));
        assert(plat_diag_handles(OBJ_RSRC, OBJ_LIVE) == 1);
    }
    assert(FreeLibrary(m) && !LockResource(first));
    assert(!remove("handles.dll"));
}

static void windows(unsigned style, int probe)
{
    WndClass cls = {0};
    int i, pass;
    cls.wc.style = style;
    for (pass = 0; pass <= cycles; pass++) {
        Window w = {0};
        HDC client;
        w.cls = &cls;
        w.parent = desktop;
        desktop->children = &w;
        w.hwnd = obj_new(OBJ_WINDOW, &w);
        client = GetDC(w.hwnd);
        assert(client && ReleaseDC(w.hwnd, client));
        for (i = 0; i < (pass ? 1 : cycles); i++) {
            HDC whole = GetWindowDC(w.hwnd);
            assert(whole && ReleaseDC(w.hwnd, whole));
            if (!probe) {
                assert(!dc_get(whole));
                assert(plat_diag_handles(OBJ_DC, OBJ_LIVE) == (style == CS_OWNDC));
                if (style == CS_OWNDC) assert(GetDC(w.hwnd) == client && dc_get(client));
            }
        }
        destroy_storage(&w);
        assert(!dc_get(client) && !wnd_get(w.hwnd));
        assert(!plat_diag_handles(0, OBJ_LIVE));
    }
}

int main(int argc, char **argv)
{
    unsigned t;
    if (argc > 1 && !strcmp(argv[1], "fatal")) {
        Handle h = obj_new(OBJ_MEM, NULL);
        expected = OBJ_DC;
        obj_set_stock(h);
        obj_set_stock(h);
        for (t = 1; t < 8191; t++) obj_new(OBJ_MEM, NULL);
        obj_new(OBJ_DC, NULL);
        abort();
    }
    if (argc == 1 || !strcmp(argv[1], "resources")) resources(argc > 1);
    if (argc == 1 || !strcmp(argv[1], "own")) windows(CS_OWNDC, argc > 1);
    if (argc == 1 || !strcmp(argv[1], "class")) windows(CS_CLASSDC, argc > 1);
    if (argc == 1) windows(0, 0);
    for (t = 0; t < OBJ_COUNT; t++) {
        unsigned made = plat_diag_handles(t, OBJ_CREATED);
        assert(made == plat_diag_handles(t, OBJ_FREED));
        if (made) printf("type=%u peak=%u created=freed=%u live=0\n", t, plat_diag_handles(t, OBJ_PEAK), made);
    }
    return 0;
}
