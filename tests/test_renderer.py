import json
from math import pi, sin
from pathlib import Path
from statistics import pstdev
import subprocess
import sys
import tempfile
import unittest

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "plugins" / "ascii-portraitator" / "skills" / "ascii-portraitator" / "scripts"
SCRIPT = SCRIPTS / "render.py"
sys.path.insert(0, str(SCRIPTS))

from matte import edge_matte, main_component
from palette import color, detect_swatches
from styles import STYLE_NAMES, render, sample_grid


def subject(background):
    image = Image.new("RGBA", (80, 80), background)
    draw = ImageDraw.Draw(image)
    draw.ellipse((26, 8, 58, 60), fill="#E4A878")
    draw.ellipse((37, 27, 47, 31), fill="#553126")
    draw.polygon(((21, 64), (35, 54), (54, 53), (68, 64), (73, 78), (14, 78)), fill="#25252A")
    return image


class PortraitTests(unittest.TestCase):
    def test_hex_colors_can_omit_hash(self):
        self.assertEqual(color(" ffffff ", {}), (255, 255, 255))
        self.assertEqual(color("000000", {}), (0, 0, 0))
        self.assertEqual(color("464646", {}), (70, 70, 70))

    def test_faint_mask_edge_stays_faint(self):
        image = Image.new("RGBA", (3, 1))
        image.putdata([(200, 200, 200, 255), (200, 200, 200, 60), (200, 200, 200, 0)])
        opaque, edge, background = sample_grid(image, 3, 1, light_ink=True)
        self.assertIsNone(background)
        self.assertGreater(edge[0], 0)
        self.assertLess(edge[0], opaque[0])

    def test_block_sampling_suppresses_stripe_aliasing_and_preserves_coverage(self):
        stripes = bytes(round(128 + 90 * sin(2 * pi * x / 11)) for x in range(480))
        frame = Image.frombytes("L", (480, 64), stripes * 64).convert("RGBA")
        alpha = Image.new("L", frame.size)
        draw = ImageDraw.Draw(alpha)
        draw.rectangle((31, 5, 442, 61), fill=255)
        draw.rectangle((29, 5, 30, 61), fill=80)
        frame.putalpha(alpha)

        baseline = list(sample_grid(frame, 48, 8, True))
        filtered = list(sample_grid(frame, 48, 8, True, antialias=True))
        self.assertEqual([sample and sample[1] for sample in filtered],
                         [sample and sample[1] for sample in baseline])
        center = slice(4 * 48 + 12, 4 * 48 + 36)
        self.assertLess(pstdev(sample[0] for sample in filtered[center]),
                        pstdev(sample[0] for sample in baseline[center]) / 3)

    def test_purple_screen(self):
        image = subject("#2C0842")
        matte = edge_matte(image, color("Deep Purple", {"deep purple": "#2C0842"}), 55)
        self.assertEqual(matte.getpixel((0, 0)), 0)
        self.assertEqual(matte.getpixel((39, 19)), 255)

    def test_main_mask_removes_small_detached_objects(self):
        mask = Image.new("L", (70, 70))
        draw = ImageDraw.Draw(mask)
        draw.ellipse((23, 8, 55, 60), fill=255)
        draw.rectangle((4, 20, 7, 22), fill=255)
        cleaned = main_component(mask)
        self.assertEqual(cleaned.getpixel((5, 21)), 0)
        self.assertEqual(cleaned.getpixel((39, 21)), 255)

    def test_all_styles_with_custom_registry(self):
        with tempfile.TemporaryDirectory() as output:
            root = Path(output)
            photo = root / "test portrait.png"
            subject((0, 0, 0, 0)).save(photo)
            registry = root / "palettes.yaml"
            registry.write_text(json.dumps({
                "default": "sample",
                "presets": {"sample": {"background": "white", "ink": "Test purple", "accent": "#FF9292"}},
                "aliases": {"test purple": "#2C0842"},
            }), encoding="utf-8")
            subprocess.run([sys.executable, str(SCRIPT), str(photo), "--palettes", str(registry),
                            "--style", "all", "--size", "200", "--out", str(root), "--text"],
                           check=True, capture_output=True, text=True)
            for style in STYLE_NAMES:
                with Image.open(root / f"test portrait-{style}.png") as result:
                    self.assertEqual(result.size, (200, 200))
                    self.assertEqual(result.getpixel((0, 0)), (255, 255, 255))
                    self.assertLess(min(result.convert("L").getextrema()), 210)
            self.assertFalse((root / "test portrait-dense.png").exists())
            half = (root / "test portrait-half-block.txt").read_text(encoding="utf-8")
            full = (root / "test portrait-full-block.txt").read_text(encoding="utf-8")
            braille = (root / "test portrait-braille.txt").read_text(encoding="utf-8")
            self.assertRegex(half, "[▀▄]")
            self.assertIn("█", full)
            self.assertRegex(braille, "[\u2801-\u28ff]")

    def test_explicit_dense_alias_matches_ascii_at_the_same_density(self):
        frame = subject((0, 0, 0, 0))
        palette = ((44, 8, 66), (255, 255, 255), None)
        ascii_image, ascii_text = render(frame, "ascii", palette, 240, 228)
        dense_image, dense_text = render(frame, "dense", palette, 240, 228)
        self.assertEqual(ascii_text, dense_text)
        self.assertEqual(ascii_image.tobytes(), dense_image.tobytes())

    def test_invalid_density_is_rejected(self):
        output = subprocess.run([sys.executable, str(SCRIPT), "ignored.png", "--size", "200",
                                 "--columns", "320"], capture_output=True, text=True)
        self.assertNotEqual(output.returncode, 0)
        self.assertIn("--columns cannot exceed", output.stderr)

    def test_cli_retains_scene_colors_and_original_ratio(self):
        with tempfile.TemporaryDirectory() as output:
            root = Path(output)
            photo = root / "scene.png"
            scene = Image.new("RGB", (240, 120), "#DA1E33")
            ImageDraw.Draw(scene).rectangle((120, 0, 239, 119), fill="#F4CE3E")
            scene.save(photo)
            for mode in ("photo", "photo-palette"):
                subprocess.run([sys.executable, str(SCRIPT), str(photo), "--matte", "keep",
                                "--aspect", "original", "--style", "full-block",
                                "--color-mode", mode, "--palette-size", "2", "--size", "240",
                                "--out", str(root)], check=True, capture_output=True, text=True)
                with Image.open(root / "scene-full-block.png") as image:
                    self.assertEqual(image.size, (240, 120))
                    self.assertEqual(image.getpixel((40, 60)), (218, 30, 51))
                    self.assertEqual(image.getpixel((200, 60)), (244, 206, 62))

    def test_detected_colors_exclude_erased_background(self):
        image = Image.new("RGBA", (64, 64), (255, 0, 0, 0))
        ImageDraw.Draw(image).rectangle((0, 0, 31, 63), fill=(0, 0, 255, 255))
        self.assertEqual(detect_swatches(image, 6), ((0, 0, 255),))

    def test_grid_exports_one_4k_png(self):
        with tempfile.TemporaryDirectory() as output:
            root = Path(output)
            photo = root / "subject.png"
            subject((0, 0, 0, 0)).save(photo)
            results = root / "results"
            subprocess.run(
                [sys.executable, str(SCRIPT), str(photo), "--grid", "--preset", "white-on-purple",
                 "--out", str(results)],
                check=True, capture_output=True, text=True,
            )
            pngs = list(results.glob("*.png"))
            self.assertEqual([path.name for path in pngs], ["subject-3x2-4k.png"])
            with Image.open(pngs[0]) as grid:
                self.assertEqual(grid.size, (4096, 2833))
                for x in (43, 1408, 2773):
                    for y in (38, 1455):
                        self.assertEqual(grid.getpixel((x, y)), (44, 8, 66))


if __name__ == "__main__":
    unittest.main()
