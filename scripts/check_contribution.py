"""check_contribution without the MCP server: validate every correction, hero area, model and own photo (schema,
sources, licences, size limits) and list the attributions to paste in the pull request description.

    .venv/bin/python scripts/check_contribution.py      exit 1 when something is wrong

The same as the `check_contribution` tool of contrib/server.py (it runs it), for agents and people working without
MCP. It rebuilds the models generated from code first, as the publishing step does.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "contrib"))
import server  # noqa: E402  (contrib/server.py: its tools are plain functions)

report = server.check_contribution()
print(json.dumps(report, indent=2, ensure_ascii=False))
sys.exit(0 if report["ok"] else 1)
