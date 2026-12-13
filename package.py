"""Build the portable plugin and standalone skill ZIPs."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
PLUGIN = ROOT / "plugins" / "ascii-portraitator"
SKILL = PLUGIN / "skills" / "ascii-portraitator"
SKILL_FILES = (
    "SKILL.md", "palettes.yaml", "requirements.txt", "requirements-masking.txt",
    "Launch ASCII Portraitator.command", "Launch ASCII Portraitator.cmd",
)
SOURCE_SUFFIXES = {".html", ".js", ".md", ".py"}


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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("dist"))
    build(parser.parse_args().out)
