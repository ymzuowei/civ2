"""Exercise the actual caravan dialog routine with scripted native UI returns.

Run with Python 3 and CXX (default c++). No game assets or Web dependencies.
"""
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = (root / "src/auto/city_production.cpp").read_text(encoding="utf-8")
start = source.index("static void city_process_production_caravan_dialog(")
end = source.index("\n/* Part of city_process_production (004ec3fe): a completed unit", start)
production = source[start:end]
fixture = r'''
#include <cassert>
#include <cstdio>
#include <cstdint>
#include <vector>
#include <initializer_list>
using uptr = uintptr_t;
using iptr = intptr_t;
using i32 = int;
using uint = unsigned;
struct City { char name[16]; unsigned char supplies[3]; int x,y,owner; };
struct Unit { unsigned char counter; };
static City cities[1];
static Unit units[1];
static int commodity_names[16];
static struct { int string_ids[256]; } label_table;
static struct { int help_pressed; } dlg_input;
static struct { int zoom_requested; } city_calc;
static char str_caravanbuilt, str_caraconfirm, str_nofoodreport;
static const int food_label = 1000;
static const int unset_cargo = 77;
struct Event { int choice, extra, confirmation, mutate_slot, mutate_good; };
static std::vector<Event> events;
static size_t step;
static Event active;
static std::vector<int> options;
static std::vector<int> confirmed;
static std::vector<int> reports;
static int food_reports;
static int label_arg;
static void mapviews_ensure_visible(int,int,int) {}
static char *label_string(int id) {
    assert((id >= 100 && id < 116) || id == food_label);
    static char name[] = "label";
    return name;
}
static void text_set_string_arg(int, const char *) { label_arg = food_label; }
static void text_set_label_arg(int, int id) { label_string(id); label_arg = id; }
static int popup_game(const char *tag) {
    assert(units[0].counter == unset_cargo);
    if (tag == &str_nofoodreport) { ++food_reports; return 0; }
    assert(tag == &str_caraconfirm);
    confirmed.push_back(label_arg);
    if (active.mutate_slot >= 0)
        cities[0].supplies[active.mutate_slot] = active.mutate_good;
    return active.confirmation;
}
static void trade_commodity_cities_dialog(uptr, int good) {
    assert(units[0].counter == unset_cargo);
    assert(good >= 0 && good < 16);
    reports.push_back(good);
}
struct Dialog {
    int result_extra = 0;
    explicit Dialog(int) {}
    void load_game_text(const char *) { options.clear(); result_extra = 0; }
    void add_option(const char *, int id, uint) { options.push_back(id); }
    int show_modal(int) {
        assert(units[0].counter == unset_cargo);
        assert(step < events.size());
        for (int slot = 0; slot < 3; ++slot) {
            const int good = (signed char)cities[0].supplies[slot];
            bool found = false;
            for (int id : options) if (id == slot) found = true;
            assert(found == (good >= 0 && good < 16));
        }
        assert(!options.empty() && options.back() == 3);
        active = events[step++];
        result_extra = active.extra;
        return active.choice;
    }
};
'''
checks = r'''
static void run(std::initializer_list<Event> script, int a, int b, int c,
                int cargo, int aa, int bb, int cc,
                std::initializer_list<int> expected_confirmed,
                std::initializer_list<int> expected_reports, int expected_food_reports) {
    events = script; step = 0;
    confirmed.clear(); reports.clear(); food_reports = 0;
    cities[0].supplies[0] = a;
    cities[0].supplies[1] = b;
    cities[0].supplies[2] = c;
    units[0].counter = unset_cargo;
    city_calc.zoom_requested = 0;
    dlg_input.help_pressed = 1;
    city_process_production_caravan_dialog(0, 0, 0);
    assert(step == events.size());
    assert(units[0].counter == cargo);
    assert((signed char)cities[0].supplies[0] == aa);
    assert((signed char)cities[0].supplies[1] == bb);
    assert((signed char)cities[0].supplies[2] == cc);
    assert(confirmed == std::vector<int>(expected_confirmed));
    assert(reports == std::vector<int>(expected_reports));
    assert(food_reports == expected_food_reports);
    assert(city_calc.zoom_requested == 1);
}
int main() {
    for (int i = 0; i < 16; ++i) commodity_names[i] = 100 + i;
    label_table.string_ids[0xc0] = food_label;
    // Signed -1 from Cancel, -2 and other invalid IDs never index supplies.
    run({{-1,0,0,-1,0},{-2,0,0,-1,0},{4,0,0,-1,0},{1,0,0,-1,0}},
        1,5,15,5,1,-5,15,{105},{},0);
    // Unavailable or invalid supply, including 16 and 127: no lookup/report.
    run({{0,0,0,-1,0},{1,1,0,-1,0},{2,0,0,-1,0},{3,0,0,-1,0}},
        -4,16,127,255,-4,16,127,{food_label},{},0);
    // Reports and rejected confirmation reopen; cargo zero remains zero.
    run({{1,1,0,-1,0},{3,1,0,-1,0},{1,0,1,-1,0},{0,0,0,-1,0}},
        0,15,-1,0,0,15,-1,{115,100},{15},1);
    // Supply changed while confirming: require a fresh explicit choice.
    run({{0,0,0,0,8},{0,0,0,-1,0}},
        2,3,4,8,-8,3,4,{102,108},{},0);
    std::puts("CARAVAN_SELECTION_BOUNDS=PASS");
}
'''
with tempfile.TemporaryDirectory(prefix="caravan-selection-") as tmp:
    path = Path(tmp)
    cpp = path / "test.cpp"
    cpp.write_text(fixture + production + checks, encoding="utf-8")
    exe = path / ("test.exe" if os.name == "nt" else "test")
    subprocess.run([*shlex.split(os.environ.get("CXX", "c++")),
                    "-std=c++11", "-O0", "-UNDEBUG", str(cpp), "-o", str(exe)],
                   check=True)
    subprocess.run([str(exe)], check=True)
