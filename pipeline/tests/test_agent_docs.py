"""The instructions for coding agents (AGENTS.md, CLAUDE.md, the skills in .claude/skills/, docs/CONTRIBUTING.md)
stay true to the code.

Agents follow them literally: a skill that names a file that was moved, or a function that was renamed, sends them
the wrong way. These tests check that the skills are well formed and listed in AGENTS.md, that every repository
path the instructions name exists, and that the code they point to is still there.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AGENTS = ROOT / "AGENTS.md"
SKILLS = ROOT / ".claude" / "skills"
DOCS = [AGENTS, ROOT / "CLAUDE.md", ROOT / "docs" / "CONTRIBUTING.md", *sorted(SKILLS.glob("*/SKILL.md"))]

# paths that are named on purpose but are not in the repository: generated, local or ignored
NOT_IN_REPO = ("client/public/world", "data/", ".venv", "server/.dev.vars", "client/dist")
TOP = ("assets/", "client/", "pipeline/", "scripts/", "server/", "contrib/", "docs/", "reference/", ".github/", ".claude/")


def front_matter(text: str) -> dict[str, str]:
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    assert m, "a SKILL.md starts with a --- front matter block ---"
    out = {}
    for line in m.group(1).splitlines():
        k, _, v = line.partition(":")
        out[k.strip()] = v.strip()
    return out


def test_claude_md_imports_agents_md():
    assert AGENTS.exists()
    assert "@AGENTS.md" in (ROOT / "CLAUDE.md").read_text().splitlines()


def test_skills_are_well_formed_and_listed():
    listed = set(re.findall(r"\| `([a-z0-9-]+)` \|", AGENTS.read_text()))
    found = set()
    for f in sorted(SKILLS.glob("*/SKILL.md")):
        meta = front_matter(f.read_text())
        name = f.parent.name
        found.add(name)
        assert meta.get("name") == name, f"{f}: name must be the folder's name"
        assert re.fullmatch(r"[a-z0-9-]{1,64}", name), f"{f}: lowercase letters, digits and hyphens"
        assert 40 <= len(meta.get("description", "")) <= 1024, f"{f}: a description says what it is for and when"
    assert found, "skills in .claude/skills/<name>/SKILL.md"
    assert found == listed, f"AGENTS.md lists {sorted(listed)}, the skills are {sorted(found)}"


def test_every_named_path_exists():
    missing = []
    for doc in DOCS:
        for token in re.findall(r"`([^`\n]+)`", doc.read_text()):
            for word in token.split():                    # also the paths inside a command
                path = word.strip("'\"").rstrip(".,:;)")
                if not path.startswith(TOP) or any(c in path for c in "<>*{}|") or path.startswith(NOT_IN_REPO):
                    continue
                if not (ROOT / path).exists():
                    missing.append(f"{doc.relative_to(ROOT)}: {path}")
    assert not missing, "named but not in the repository:\n" + "\n".join(missing)


# code the instructions point to: (text that must be in the file, file)
POINTERS = [
    ("BUILDING_FIELDS = {", "pipeline/overrides.py"),
    ("MODEL_FIELDS = {", "pipeline/overrides.py"),
    ("def build_generated_models(", "pipeline/overrides.py"),
    ("def ycyl(", "assets/src/archiotto.py"),
    ("def ycyl(", "assets/src/porcile.py"),
    ("def lathe(", "assets/src/library.py"),
    ("def tube(", "assets/src/library.py"),
    ("def disc(", "assets/src/library.py"),
    ("def uv_quad(", "assets/src/library.py"),
    ("ASSETS = {", "assets/src/library.py"),
    ('metadata.get("tile", 0.3)', "assets/src/library.py"),
    ("const STRUCTURES", "client/src/editor.ts"),
    ("const SEAT_ASSETS", "client/src/editor.ts"),
    ("setRoom(", "client/src/terrain.ts"),
    ("__game", "client/src/main.ts"),
    ("params.has('nointro')", "client/src/main.ts"),
    ("params.get('asset')", "client/src/main.ts"),
    ("def check_contribution(", "contrib/server.py"),
    ("def P(s, d)", "pipeline/heroes/src/bar_napoleone.py"),
]


def test_the_code_they_point_to_is_there():
    for text, path in POINTERS:
        assert text in (ROOT / path).read_text(), f"{path} no longer has {text!r}: update AGENTS.md and the skills"
