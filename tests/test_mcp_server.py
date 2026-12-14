"""Exercise the same stdio tool calls a desktop client makes."""
import base64
from importlib.util import find_spec
from io import BytesIO
from pathlib import Path
import sys
import tempfile
import unittest

from PIL import Image, ImageDraw

SERVER = (Path(__file__).resolve().parents[1] / "plugins" / "ascii-portraitator" / "skills"
          / "ascii-portraitator" / "scripts" / "mcp_server.py")


@unittest.skipUnless(find_spec("mcp"), "Run with the locked MCP dependencies.")
class MCPTests(unittest.IsolatedAsyncioTestCase):
    async def test_stdio_tools(self):
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            workspace = root / "portrait workspace"
            workspace.mkdir()
            photo = Image.new("RGBA", (90, 90))
            draw = ImageDraw.Draw(photo)
            draw.ellipse((25, 10, 65, 65), fill="#E4A878")
            draw.polygon(((25, 62), (65, 62), (78, 87), (12, 87)), fill="#25252A")
            photo.save(workspace / "test photo.png")
            photo.save(root / "outside.png")
            Image.new("RGB", (120, 60), (200, 50, 75)).save(workspace / "scene.png")

            params = StdioServerParameters(command=sys.executable,
                                           args=[str(SERVER), "--workspace", str(workspace)])
            async with stdio_client(params) as (read, write):
                async with ClientSession(read, write) as client:
                    await client.initialize()
                    tools = await client.list_tools()
                    self.assertEqual({tool.name for tool in tools.tools}, {"render_portrait", "render_grid"})
                    self.assertEqual((await client.call_tool(
                        "render_portrait", {"photo": "../outside.png"})).isError, True)
                    self.assertEqual((await client.call_tool(
                        "render_grid", {"photo": "test photo.png", "styles": ["ascii"] * 6})).isError, True)
                    self.assertTrue((await client.call_tool(
                        "render_portrait", {"photo": "test photo.png", "size": 200,
                                            "options": {"columns": 201}})).isError)
                    self.assertFalse((workspace / "portraits").exists())

                    portrait = await client.call_tool("render_portrait", {
                        "photo": "test photo.png", "style": "full-block", "size": 240,
                        "options": {"preset": "white-on-purple", "columns": 42},
                    })
                    self.assertFalse(portrait.isError, portrait.content)
                    self.assert_output(portrait.structuredContent, workspace, (240, 240), ["full-block"])
                    preview, = [item for item in portrait.content if item.type == "image"]
                    with Image.open(BytesIO(base64.b64decode(preview.data))) as thumbnail:
                        self.assertEqual(thumbnail.size, (240, 240))

                    scene = await client.call_tool("render_portrait", {
                        "photo": "scene.png", "style": "full-block", "size": 240,
                        "options": {"matte": "keep", "aspect": "original", "color_mode": "photo", "preview": False},
                    })
                    self.assertFalse(scene.isError, scene.content)
                    self.assert_output(scene.structuredContent, workspace, (240, 120), ["full-block"])
                    with Image.open(scene.structuredContent["path"]) as image:
                        self.assertEqual(image.getpixel((20, 20)), (200, 50, 75))

                    styles = ["braille", "halftone", "crosshatch", "hex-mosaic", "poster-ink", "scanlines"]
                    grid = await client.call_tool("render_grid", {
                        "photo": str(workspace / "test photo.png"), "styles": styles,
                        "options": {"preview": False},
                    })
                    self.assertFalse(grid.isError, grid.content)
                    self.assert_output(grid.structuredContent, workspace, (4096, 2833), styles)
                    self.assertFalse(any(item.type == "image" for item in grid.content))
                    self.assertNotEqual(Path(grid.structuredContent["path"]).parent,
                                        Path(portrait.structuredContent["path"]).parent)

    def assert_output(self, metadata, workspace, dimensions, styles):
        self.assertEqual((metadata["width"], metadata["height"]), dimensions)
        self.assertEqual(metadata["styles"], styles)
        path = Path(metadata["path"]).resolve()
        self.assertTrue(path.is_relative_to((workspace / "portraits").resolve()))
        with Image.open(path) as output:
            self.assertEqual(output.size, dimensions)
            output.verify()
