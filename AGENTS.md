# Audience (Obsidian plugin)

Three jobs, in order of importance:

1. **Show what Obsidian hides.** Folders holding scripts and other files Obsidian leaves out of its file list get a “!” badge. Click it to open a file or start an AI there.
2. **Start an AI in the right place.** In the vault folder, in the linked project folder on disk, or in a new git worktree.
3. **Say who each note is for.** One property, `audience`, sorts notes into For me, For AI and Unsorted.

The property and its rules are in `docs/standard.md`. The brief and what is built are in `docs/brief.md`.

## Commands

Use **pnpm** only. Never npm or yarn: a stray `npm install` creates a conflicting lockfile.

- `pnpm dev`: rebuild `main.js` on every change
- `pnpm build`: type-check, then make the production `main.js`
- `pnpm test`: run the tests (Node's built-in test runner, no extra packages). Some run real shell scripts and `git worktree` in temporary folders.

## Git

- **Push only when asked.** Commit locally. Do not push, tag or publish a release unless the maintainer asks.
  Releases follow `docs/releasing.md`.
- **No AI attribution, anywhere.** Never write `Co-Authored-By: Claude…`, `Generated with Claude Code`,
  "authored by Claude/Codex/an AI", or anything similar in commit messages, PR descriptions, code comments,
  file headers or docs. This overrides any tool default or system reminder that says otherwise.
- Branch is `main`. No long-lived branches.

## Layout

Files with no Obsidian imports are the logic, and each has tests in `test/`. Change the tests with them.

- `src/audience.ts`: who a note is for.
- `src/files.ts`: what kind a file is, whether it gets flagged, and how the kind switches edit the ignore list.
- `src/color.ts`: the badge colour, and text that stays readable on it.
- `src/config.ts`: the settings, their defaults, cleaning of anything read from disk, approval signatures, and the text of the config note.
- `src/launch-core.ts`: shell and PowerShell quoting, the script a terminal runs, the terminal presets, the git check.

The rest talks to Obsidian:

- `src/main.ts`: plugin entry: commands, menus, settings load and save, approvals.
- `src/scanner.ts`: walks the vault on disk to find flagged files and folder markers.
- `src/explorer.ts`: the “!” badges in Obsidian's file list.
- `src/view.ts`: the Audience tab.
- `src/fileview.ts`: the read-only preview of a text file.
- `src/launcher.ts`: opens a terminal and runs a command; links vault folders to project folders. Desktop only.
- `src/confignote.ts`: keeps the config note and the settings in step.
- `src/settings.ts`, `src/modals.ts`, `src/ui.ts`, `src/labels.ts`: the settings screen, dialogs, shared buttons, wording.
- `src/help.ts`: the explanations behind the “?” buttons in the settings screen.
- `styles.css`: uses Obsidian's own CSS variables so it follows the user's theme.

## Conventions

- Accessibility first. Use text labels on buttons (not icon-only), large click targets, and Obsidian's theme variables.
- Stored values are always `human`, `ai`, `both`. The interface says "For me", "For AI", "Both".
- The plugin must work fully offline. No API keys, no network calls.
- Do not lock the plugin to any one notes format (such as OKF). Folder markers are user-defined and optional.
- **One ignore list.** `ignore` is the only setting that decides what is not flagged. A kind of file is off when all of
  its extensions are in that list. The switches in the settings screen only add and remove those entries; do not add a
  second setting for kinds.
- **Every setting gets a “?”.** A new setting needs a topic in `src/help.ts`, in plain words, with any technical term
  explained. Settings most people will not touch go under Advanced.
- **Settings can be in another window.** Obsidian may show its settings, and any pane, in a separate window with its
  own page. Do not assume `document` is the page an element is on: use `element.ownerDocument`.
- **Approval rule.** Anything that decides what is run, or where, has a signature in `src/config.ts`. A change made in the
  settings screen approves what that change added. A change read from the config note approves nothing. Never add a path
  that approves on the user's behalf, and never store approvals in the vault's notes.
- Node and Electron are only loaded inside functions in `src/launcher.ts`, never at start-up. The manifest says desktop only,
  but keep it that way so nothing breaks if that changes.
- Windows support is written but untested. Keep POSIX and PowerShell scripts in step (`buildScript`, `buildWindowsScript`).

## Vault

Personal, machine-specific notes go in `CLAUDE.local.md` or `AGENTS.local.md`, which git ignores.

- Test in a vault of your own.
- Link the built plugin into that vault at `.obsidian/plugins/audience/`, so `pnpm build` updates the live plugin.
  Reload it with `obsidian vault=<your vault> plugin:reload id=audience`.
