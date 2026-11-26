// Building the text of what gets run. No Obsidian or Node imports, so it can be tested on its own.

/** Wraps a value so a shell treats it as one literal word, whatever it contains. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Replaces {{name}} placeholders. Unknown names become an empty value. */
export function fillTemplate(template: string, values: Record<string, string>, quote: boolean): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, name: string) => {
    const value = values[name] ?? "";
    return quote ? shellQuote(value) : value;
  });
}

export function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? home + path.slice(1) : path;
}

/** Shortens a path under the home folder to start with "~". */
export function abbreviateHome(path: string, home: string): string {
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

export function defaultBranch(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `ai/${date}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** Letters, digits, dot, dash, underscore and slash. Enough for a branch name, and safe to pass to git. */
export function isValidBranch(name: string): boolean {
  return /^[A-Za-z0-9._/-]+$/.test(name) && !name.startsWith("-") && !name.startsWith("/") && !name.includes("..");
}

/** "my project" -> "my-project", for guessing a project folder from a vault folder name. */
export function kebab(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface LaunchPlan {
  /** Absolute folder the command starts in. Ignored when a worktree is being made. */
  cwd: string;
  /** The command line, already filled in and quoted. */
  run: string;
  /** Shown in the terminal before the command starts. */
  title: string;
  worktree?: { project: string; path: string; branch: string };
}

/**
 * The shell script a terminal window runs.
 * It deletes itself, moves to the right folder, runs the command,
 * and then leaves a normal shell open so the window does not vanish.
 */
export function buildScript(plan: LaunchPlan): string {
  const lines = [
    "#!/bin/sh",
    "# Written by the Audience plugin for Obsidian. Safe to delete.",
    'rm -f -- "$0"',
    'keep_open() { exec "${SHELL:-/bin/sh}" -l; }',
  ];

  if (plan.worktree) {
    const { project, path, branch } = plan.worktree;
    lines.push(
      `cd -- ${shellQuote(project)} || { echo "Audience: could not open the project folder."; keep_open; }`,
      `git worktree add -b ${shellQuote(branch)} ${shellQuote(path)} || { echo; echo "Audience: could not create the worktree."; keep_open; }`,
      `cd -- ${shellQuote(path)} || keep_open`,
    );
  } else {
    lines.push(`cd -- ${shellQuote(plan.cwd)} || { echo "Audience: could not open the folder."; keep_open; }`);
  }

  lines.push(`echo ${shellQuote(`Audience: ${plan.title}`)}`, 'echo "Folder: $(pwd)"', "echo", plan.run, "keep_open", "");
  return lines.join("\n");
}

/**
 * True when a folder, or a folder above it, holds a ".git" entry, so git can make a worktree from it.
 * ".git" is a folder in a normal repository and a file inside a worktree; both count.
 * Many project folders are not kept in git, and that is fine: worktree buttons are hidden for them.
 * Takes the file check as a parameter so it can be tested without a disk.
 */
export function isGitFolder(folder: string, exists: (path: string) => boolean): boolean {
  let current = folder.replace(/\/+$/, "") || "/";
  for (;;) {
    if (exists(current === "/" ? "/.git" : `${current}/.git`)) return true;
    if (current === "/" || current === "") return false;
    const cut = current.lastIndexOf("/");
    current = cut <= 0 ? "/" : current.slice(0, cut);
  }
}

export function defaultTerminal(platform: string): string {
  if (platform === "darwin") return "open -a Terminal {{script}}";
  return "x-terminal-emulator -e {{script}}";
}
