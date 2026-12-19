import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import model_budgets as mb


def test_every_model_within_its_budget():
    problems = []
    for kind, name, path in mb.all_models():
        bad = mb.over_budget(kind, mb.glb_stats(path))
        if bad:
            problems.append(f"{kind}/{name}: " + "; ".join(bad))
    assert not problems, "models over their performance budget (pipeline/model_budgets.py):\n" + "\n".join(problems)


def test_light_copies_are_lighter():
    problems = [f"{name}: {msg}" for kind, name, _ in mb.all_models() if kind == "library" and (msg := mb.light_copy_heavier(name))]
    assert not problems, "\n".join(problems)


def test_generated_uncommitted_models_are_not_checked():
    # generated at publish time and gitignored: present only after a local publish build,
    # so checking them made the suite pass in CI and fail locally on the same commit
    names = {name for kind, name, _ in mb.all_models() if kind == "models"}
    assert "via_caprera_51a_interno" not in names


def test_budget_catches_a_heavy_model():
    assert mb.over_budget("library", {"triangles": 50_000, "materials": 3, "texture_px": 512, "megabytes": 0.4}) == ["triangles 50000 > 20000"]
