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

## What is built (0.4.0)

1. **“!” badges** on folders in Obsidian's file list that hold scripts or other files Obsidian leaves out, with a menu to open a file or start an AI. A count in the status bar.
2. **The Audience tab**: Scripts & files, For me, For AI, Unsorted.
3. **File preview**: text files such as scripts open read-only inside Obsidian. Everything else opens in its own app.
4. **Launchers**: vault folder, linked project folder, or a new worktree. Custom commands with help text.
5. **Config note**: every setting in one note written as a prompt, kept in step with the settings screen, with a “walk me through my setup” action.
6. **Approval guard**: a command, project link or terminal setting changed outside the settings screen does not run until approved in Obsidian.
7. **Folder labels** (called `markers` in the settings): user-defined labels for folders containing given files, each with its own explanation. OKF is one example, not a requirement.
8. **Settings screen written for someone new**: a “?” beside every setting opens a plain explanation, the badge colour can be chosen, the config note is moved through a dialog that says what will happen first, and terminal and worktree settings sit under Advanced.

9. **Narrow to one folder**: “Show in the Audience tab” from a badge shows only that folder. The other folders wait in a greyed-out box with a switch to show them. Every folder has “Open folder” and “Copy folder path”, and a linked project has “Open project folder” and “Copy project path”.
10. **Projects without git**: many project folders are not kept in git, and that is fine. When a linked project is not, its “new worktree” buttons are hidden and a short note says why. Folders with no link yet still show them, and the command still stops with a plain message if the project turns out not to be in git.
11. **Terminal picker**: Advanced settings show a button for each terminal app found on the computer (Terminal, iTerm2, Ghostty, WezTerm, Kitty, Alacritty, Rio on macOS; the common ones on Linux). One click fills in the command. The AI tool starts through the login shell, so tools installed with Homebrew or npm are found in any terminal.

## Not built yet

- A terminal inside Obsidian (other plugins do this).
- Editing a script inside Obsidian (the preview is read-only by design).

## Decisions so far

- Property name is `audience`, not `for`.
- Project folder mapping will live in the config note, not scattered across folders.
- The first launcher version opens the normal terminal app, not a terminal inside Obsidian.
- Desktop and mobile for the core. Launchers are desktop only (macOS tested; Linux and Windows written but untested). Windows runs a PowerShell script in a PowerShell window or Windows Terminal.
- The “!” badge is the main way in. It is added to Obsidian's file list directly because Obsidian has no official way to do it, so it may need fixing after an Obsidian update. The tab does not depend on it.
- One list, `ignore`, decides what is not flagged. A kind of file (scripts, data, databases, documents, archives, media) is switched off by putting all of its extensions in that list, which is what the switches in the settings screen do. Media is off by default. Any other file Obsidian cannot show is flagged unless its name is ignored. This replaced a separate `alsoFlag` setting in 0.2, where the scripts switch did nothing.
- Approvals live in the plugin's own data file, never in the vault's notes.

## Prior art checked (November 2026)

- No existing per-note standard for human versus AI audience was found.
- Agent Change Review: shows edits made outside Obsidian. Complements this plugin.
- OKF Wiki, obsidian-okf: OKF-specific.
- Claude Sidebar, Open in Terminal: launch an agent in a folder, but do not map vault folders to project folders or create worktrees.
