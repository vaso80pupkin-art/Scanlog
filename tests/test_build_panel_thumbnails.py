import base64
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BUILDER_PATH = ROOT / "scripts" / "build_panel_thumbnails.py"
SPEC = importlib.util.spec_from_file_location("build_panel_thumbnails", BUILDER_PATH)
builder = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = builder
SPEC.loader.exec_module(builder)


class BuildPanelThumbnailsTests(unittest.TestCase):
    def setUp(self):
        self.jpeg = b"\xff\xd8\xfffixture-jpeg\xff\xd9"
        data_uri = "data:image/jpeg;base64," + base64.b64encode(self.jpeg).decode("ascii")
        self.rows = [
            {"code": "K01-53H", "series": "Fabric", "img": data_uri},
            {"code": "M/P-300A", "series": "Future", "img": data_uri},
        ]
        self.html = "<script>const DATA = " + json.dumps(self.rows) + ";</script>"

    def test_extracts_images_and_normalizes_known_alias(self):
        thumbnails = builder.extract_thumbnails(self.html)
        self.assertEqual([item.article for item in thumbnails], ["K01-53N", "M/P-300A"])
        self.assertEqual([item.filename for item in thumbnails], ["K01-53N.jpg", "M_P-300A.jpg"])
        self.assertTrue(all(item.content == self.jpeg for item in thumbnails))

    def test_build_writes_images_manifest_and_check_detects_new_source_items(self):
        with tempfile.TemporaryDirectory() as temporary:
            output_dir = Path(temporary) / "assets" / "panel-thumbnails"
            count = builder.build_from_html(self.html, output_dir)
            self.assertEqual(count, 3)
            self.assertEqual((output_dir / "K01-53N.jpg").read_bytes(), self.jpeg)
            self.assertEqual((output_dir / "M_P-300A.jpg").read_bytes(), self.jpeg)
            supplemental = builder.SUPPLEMENTAL_SOURCE_DIR / "M_P-028K.jpg"
            self.assertEqual((output_dir / "M_P-028K.jpg").read_bytes(), supplemental.read_bytes())

            manifest = (output_dir / "manifest.js").read_text(encoding="utf-8")
            self.assertIn('"K01-53N":"assets/panel-thumbnails/K01-53N.jpg"', manifest)
            self.assertIn('"M/P-300A":"assets/panel-thumbnails/M_P-300A.jpg"', manifest)
            self.assertIn('"M/P-028K":"assets/panel-thumbnails/M_P-028K.jpg"', manifest)
            self.assertEqual(builder.build_from_html(self.html, output_dir, check=True), 3)

            future_rows = self.rows + [{"code": "K01-400N", "series": "Future", "img": self.rows[0]["img"]}]
            future_html = "<script>const DATA = " + json.dumps(future_rows) + ";</script>"
            with self.assertRaisesRegex(builder.BuildError, "Run `npm run build`"):
                builder.build_from_html(future_html, output_dir, check=True)

    def test_rejects_non_json_or_missing_data_array(self):
        with self.assertRaisesRegex(builder.BuildError, "Could not find"):
            builder.extract_thumbnails("<script>const PRODUCTS = [];</script>")


if __name__ == "__main__":
    unittest.main()
