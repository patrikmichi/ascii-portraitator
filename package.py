"""Build the portable plugin, standalone skill, and desktop MCP bundle."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
PLUGIN = ROOT / "plugins" / "ascii-portraitator"
SKILL = PLUGIN / "skills" / "ascii-portraitator"
MCP = ROOT / "mcp"
SKILL_FILES = (
    "SKILL.md", "palettes.yaml", "requirements.txt", "requirements-masking.txt",
    "Launch ASCII Portraitator.command", "Launch ASCII Portraitator.cmd",
)
SOURCE_SUFFIXES = {".css", ".html", ".js", ".md", ".py", ".txt"}
MCP_SCRIPTS = ("mcp_server.py", "contact_sheet.py", "matte.py", "palette.py", "styles.py")


def build(output):
    output.mkdir(parents=True, exist_ok=True)
    skill_files = [SKILL / name for name in SKILL_FILES]
    for folder in ("assets", "references", "scripts"):
        skill_files.extend(path for path in (SKILL / folder).rglob("*")
                           if path.is_file() and path.suffix in SOURCE_SUFFIXES and not path.is_symlink())
    plugin_files = [
        PLUGIN / "plugin.json",
        PLUGIN / ".claude-plugin" / "plugin.json",
        PLUGIN / "assets" / "icon.png",
        *skill_files,
    ]
    for name, files, parent in (("plugin", plugin_files, PLUGIN), ("skill", skill_files, SKILL.parent)):
        archive_path = output / f"ascii-portraitator-{name}.zip"
        with ZipFile(archive_path, "w", compression=ZIP_DEFLATED) as archive:
            for path in sorted(files):
                archive.write(path, path.relative_to(parent).as_posix())
            archive.write(ROOT / "LICENSE", "LICENSE" if name == "plugin" else f"{SKILL.name}/LICENSE")
        print(archive_path)

    bundle_path = output / "ascii-portraitator.mcpb"
    with ZipFile(bundle_path, "w", compression=ZIP_DEFLATED) as bundle:
        for name in ("manifest.json", "pyproject.toml", "uv.lock"):
            bundle.write(MCP / name, name)
        bundle.write(ROOT / "LICENSE", "LICENSE")
        bundle.write(PLUGIN / "assets" / "icon.png", "assets/icon.png")
        for path in (SKILL / "palettes.yaml", *(SKILL / "scripts" / name for name in MCP_SCRIPTS)):
            bundle.write(path, path.relative_to(PLUGIN).as_posix())
    print(bundle_path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("dist"))
    build(parser.parse_args().out)
