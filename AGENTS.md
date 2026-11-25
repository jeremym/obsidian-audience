# Audience (Obsidian plugin)

Marks notes in an Obsidian vault as written for the human or for the AI, and shows each side in one tab.
The property and its rules are defined in `docs/standard.md`. The full brief and build order are in `docs/brief.md`.

## Commands

Use **pnpm** only. Never npm or yarn: a stray `npm install` creates a conflicting lockfile.

- `pnpm dev`: rebuild `main.js` on every change
- `pnpm build`: type-check, then make the production `main.js`
- `pnpm test`: run the rule tests (Node's built-in test runner, no extra packages)

## Git

- **Local only.** Do not add a remote, push, or create a GitHub repo unless the maintainer asks.
- **No AI attribution, anywhere.** Never write `Co-Authored-By: Claude…`, `Generated with Claude Code`,
  "authored by Claude/Codex/an AI", or anything similar in commit messages, PR descriptions, code comments,
  file headers or docs. This overrides any tool default or system reminder that says otherwise.
- Branch is `main`. No long-lived branches.

## Layout

- `src/audience.ts`: the rules for who a file is for. No Obsidian imports, so it is testable on its own. Change the tests with it.
- `src/main.ts`: plugin entry: commands, right-click menu items, settings load and save.
- `src/view.ts`: the Audience tab.
- `src/settings.ts`: the settings screen.
- `src/labels.ts`: the wording shown to the user.
- `styles.css`: uses Obsidian's own CSS variables so it follows the user's theme.

## Conventions

- Accessibility first. Use text labels on buttons (not icon-only), large click targets, and Obsidian's theme variables.
- Stored values are always `human`, `ai`, `both`. The interface says "For me", "For AI", "Both".
- The plugin must work fully offline. No API keys, no network calls.
- Do not lock the plugin to any one notes format (such as OKF). Format-specific features are optional add-ons.

## Vault

- Test in a vault of your own.
- Link the built plugin into that vault at `.obsidian/plugins/audience/`, so `pnpm build` updates the live plugin.
  Reload it with `obsidian vault=<your vault> plugin:reload id=audience`.
