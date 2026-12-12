"""T015 Terrain Guide validates/rebuilds the exact current HD pruned index."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class TerrainGuideHdCacheTests(unittest.TestCase):
    def test_guide_rebuilds_stale_keep_revision_and_reports_missing_tiles(self):
        src = (ROOT / "src/web/terrain_guide.js").read_text(encoding="utf-8")
        self.assertIn("meta.keep !== KEEP.join(' ')", src)
        self.assertIn("await prunePack((k) => store.hdGet(k), info.chunk)", src)
        self.assertIn("await keepPruned(store, info, rebuilt)", src)
        self.assertIn("reader.has = (key) => entries.has(key)", src)
        self.assertIn("guideHdKeys().filter((key) => !hd.has(key))", src)
        self.assertIn("hdCacheError", src)
        self.assertIn("hdRenderError", src)

    def test_rebuild_uses_existing_cache_only(self):
        src = (ROOT / "src/web/terrain_guide.js").read_text(encoding="utf-8")
        cache = src.split("export async function cachedHdReader", 1)[1].split("function classicCrop", 1)[0]
        self.assertIn("store.hdGet(k)", cache)
        self.assertNotIn("fetch(", cache)
        self.assertNotIn("download(", cache)


if __name__ == "__main__":
    unittest.main()
