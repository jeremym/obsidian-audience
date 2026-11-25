# Brief

## The problem

Claude Code and Codex put files into sub-folders of the Obsidian vault.
Nothing in Obsidian shows which files are meant for the AI and which are meant for the person,
and there is no easy way to start an agent in the right place from inside the vault.

## What we are building

1. **A standard.** One property, `audience`, that says who a file is for. See `standard.md`.
   No lock-in to OKF or any other format.
2. **A tab.** Three lists: For me, For AI, Unsorted. One click moves a note between them.
   Unsorted is the inbox that catches whatever an agent left unmarked.
3. **Launchers.** Each vault folder can point at a real project folder on disk. Actions:
   open an AI in this vault folder, in the mapped project folder, or in a new worktree
   (a separate working copy of the code on its own branch).
   Custom commands, each with a name, the command, where it runs, and a help field.
4. **Configuration as a note.** All settings live in one Markdown note, written as a prompt,
   so an agent can read it and explain the setup to the user. The settings screen edits the same data.
   A command changed outside the settings screen must be re-approved by the user before it runs,
   because agents can write to the vault.
5. **Optional detectors.** Badges for folders that hold an OKF bundle, scripts, or a database.

## Build order

1. Plugin core: the property rules, the tab, one-click sorting. **Done in 0.1.0.**
2. Tell Claude and Codex to set `audience` on every note they write. **Done:** added to both tools' Obsidian skills.
3. Launchers: project mapping, the three actions, custom commands.
4. Config note: the prompt-style note, a "walk me through my setup" action, the approval guard.
5. Optional detectors, with file-tree badges last (Obsidian has no official way to decorate the file tree).

## Decisions so far

- Property name is `audience`, not `for`.
- Project folder mapping will live in the config note, not scattered across folders.
- The first launcher version opens the normal terminal app, not a terminal inside Obsidian.
- Desktop and mobile for the core. Launchers will be desktop only.

## Prior art checked (November 2026)

- No existing per-note standard for human versus AI audience was found.
- Agent Change Review: shows edits made outside Obsidian. Complements this plugin.
- OKF Wiki, obsidian-okf: OKF-specific.
- Claude Sidebar, Open in Terminal: launch an agent in a folder, but do not map vault folders to project folders or create worktrees.
