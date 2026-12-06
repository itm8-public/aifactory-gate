@AGENTS.md

Claude Code reads this file and not AGENTS.md by itself, so the line above brings the shared rules in. Keep the rules for every tool in AGENTS.md.

## Code comments

No code comments. Put a decision in `docs/code-decisions.md` and a shortcut in an issue. `templates/aifactory-gate.yml` keeps its comments: customers copy it as their caller workflow. Directives stay, including the version comment after a SHA-pinned action.
