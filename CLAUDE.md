# plain-workflow repo rules

These rules apply to every change in this repo. They are review-blocking.

- Every commit must bump `version` in `.claude-plugin/plugin.json`. Use minor for new behavior and patch for a fix.
- A new or changed config key must update `config.example.json`, the README Configuration section, and the template in `skills/safe-review/SKILL.md` step 3.
- An always-on rule must change in `CLAUDE-BLOCK.md` and `hooks/plain-speak-reminder.sh` together.
- Skill and README text must pass `python3 skills/simple-english/linter.py <file>` with no new violations.
- Never commit a real Jira host, project key, or other org data. `config.example.json` stays empty.
