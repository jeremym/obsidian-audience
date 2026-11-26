// Building the text of what gets run. No Obsidian or Node imports, so it can be tested on its own.

/** Wraps a value so a shell treats it as one literal word, whatever it contains. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Wraps a value so PowerShell treats it as one literal word. Inside single quotes only ' needs doubling. */
export function powershellQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Wraps a path for a Windows command line, which cmd.exe reads first. Windows paths cannot contain a double quote,
 * so plain double quotes are enough.
 */
export function windowsPathQuote(value: string): string {
  return `"${value.replace(/"/g, "")}"`;
}

/**
 * Replaces {{name}} placeholders. Unknown names become an empty value.
 * `quote` is true for POSIX shell quoting, or a function for another shell.
 */
export function fillTemplate(
  template: string,
  values: Record<string, string>,
  quote: boolean | ((value: string) => string),
): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, name: string) => {
    const value = values[name] ?? "";
    if (typeof quote === "function") return quote(value);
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

  // Run through a login shell so the user's own PATH is set up: some terminals start the script without it,
  // and then tools installed with Homebrew or npm are not found.
  const run = `"\${SHELL:-/bin/sh}" -lc ${shellQuote(plan.run)}`;
  lines.push(`echo ${shellQuote(`Audience: ${plan.title}`)}`, 'echo "Folder: $(pwd)"', "echo", run, "keep_open", "");
  return lines.join("\n");
}

/**
 * The PowerShell script a terminal window runs on Windows. Same steps as the POSIX one: it deletes itself,
 * moves to the right folder (making the worktree first if asked), and runs the command. The window stays open
 * because PowerShell is started with -NoExit. Written with a byte order mark so Windows PowerShell 5.1 reads it
 * as UTF-8. Not yet tested on a Windows machine.
 */
export function buildWindowsScript(plan: LaunchPlan): string {
  const q = powershellQuote;
  const lines = [
    "# Written by the Audience plugin for Obsidian. Safe to delete.",
    "Remove-Item -LiteralPath $PSCommandPath -ErrorAction SilentlyContinue",
  ];
  const go = (folder: string, message: string): string =>
    `try { Set-Location -LiteralPath ${q(folder)} -ErrorAction Stop } catch { Write-Host ${q(message)}; return }`;

  if (plan.worktree) {
    const { project, path, branch } = plan.worktree;
    lines.push(
      go(project, "Audience: could not open the project folder."),
      `git worktree add -b ${q(branch)} ${q(path)}`,
      `if ($LASTEXITCODE -ne 0) { Write-Host ''; Write-Host 'Audience: could not create the worktree.'; return }`,
      go(path, "Audience: could not open the new worktree."),
    );
  } else {
    lines.push(go(plan.cwd, "Audience: could not open the folder."));
  }
  lines.push(`Write-Host ${q(`Audience: ${plan.title}`)}`, 'Write-Host "Folder: $((Get-Location).Path)"', "Write-Host ''", plan.run, "");
  return `\uFEFF${lines.join("\r\n")}`;
}

/**
 * True when a folder, or a folder above it, holds a ".git" entry, so git can make a worktree from it.
 * ".git" is a folder in a normal repository and a file inside a worktree; both count.
 * Many project folders are not kept in git, and that is fine: worktree buttons are hidden for them.
 * Takes the file check as a parameter so it can be tested without a disk.
 */
export function isGitFolder(folder: string, exists: (path: string) => boolean): boolean {
  // Windows paths use backslashes; walk them with forward slashes, which Windows also accepts.
  let current = folder.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  for (;;) {
    if (exists(current === "/" ? "/.git" : `${current}/.git`)) return true;
    if (current === "/" || current === "") return false;
    const cut = current.lastIndexOf("/");
    current = cut <= 0 ? "/" : current.slice(0, cut);
  }
}

/** Windows' default: a plain PowerShell window, which every Windows 10 and 11 computer has. */
const WINDOWS_POWERSHELL = 'start "Audience" powershell.exe -NoLogo -NoExit -ExecutionPolicy Bypass -File {{script}}';

/** One terminal app the settings screen can fill in with a single click. */
export interface TerminalPreset {
  name: string;
  /** "darwin" is macOS, "win32" is Windows. */
  platform: "darwin" | "linux" | "win32";
  /** The command that opens a new window running the script. {{script}} is the script's path. */
  template: string;
  /** macOS: the app's name in Applications, without ".app". */
  app?: string;
  /** Linux and Windows: the program's name, looked for on the PATH. */
  binary?: string;
}

/**
 * Commands that open each terminal app with the plugin's script. On macOS, “open” is used so the app is found
 * without depending on the PATH, which is short when Obsidian is started from the Dock.
 * Left out on purpose: Warp and Hyper, which cannot be told to run a file from outside the app.
 */
export const TERMINAL_PRESETS: readonly TerminalPreset[] = [
  { name: "Terminal", platform: "darwin", app: "Terminal", template: "open -a Terminal {{script}}" },
  { name: "iTerm2", platform: "darwin", app: "iTerm", template: "open -a iTerm {{script}}" },
  { name: "Ghostty", platform: "darwin", app: "Ghostty", template: "open -a Ghostty {{script}}" },
  { name: "WezTerm", platform: "darwin", app: "WezTerm", template: "open -na WezTerm --args start -- {{script}}" },
  { name: "Kitty", platform: "darwin", app: "kitty", template: "open -na kitty --args {{script}}" },
  { name: "Alacritty", platform: "darwin", app: "Alacritty", template: "open -na Alacritty --args -e {{script}}" },
  { name: "Rio", platform: "darwin", app: "Rio", template: "open -na Rio --args -e {{script}}" },

  { name: "Default terminal", platform: "linux", binary: "x-terminal-emulator", template: "x-terminal-emulator -e {{script}}" },
  { name: "GNOME Terminal", platform: "linux", binary: "gnome-terminal", template: "gnome-terminal --window -- {{script}}" },
  { name: "Ptyxis", platform: "linux", binary: "ptyxis", template: "ptyxis --new-window -- {{script}}" },
  { name: "GNOME Console", platform: "linux", binary: "kgx", template: "kgx -e {{script}}" },
  { name: "Konsole", platform: "linux", binary: "konsole", template: "konsole -e {{script}}" },
  { name: "Xfce Terminal", platform: "linux", binary: "xfce4-terminal", template: "xfce4-terminal --window -x {{script}}" },
  { name: "Ghostty", platform: "linux", binary: "ghostty", template: "ghostty -e {{script}}" },
  { name: "WezTerm", platform: "linux", binary: "wezterm", template: "wezterm start -- {{script}}" },
  { name: "Kitty", platform: "linux", binary: "kitty", template: "kitty {{script}}" },
  { name: "Alacritty", platform: "linux", binary: "alacritty", template: "alacritty -e {{script}}" },
  { name: "foot", platform: "linux", binary: "foot", template: "foot {{script}}" },
  { name: "xterm", platform: "linux", binary: "xterm", template: "xterm -e {{script}}" },

  // Windows: the script is PowerShell. Not yet tested on a Windows machine.
  { name: "PowerShell window", platform: "win32", binary: "powershell.exe", template: WINDOWS_POWERSHELL },
  {
    name: "Windows Terminal",
    platform: "win32",
    binary: "wt.exe",
    template: "wt.exe -w new powershell.exe -NoLogo -NoExit -ExecutionPolicy Bypass -File {{script}}",
  },
  {
    name: "PowerShell 7",
    platform: "win32",
    binary: "pwsh.exe",
    template: 'start "Audience" pwsh.exe -NoLogo -NoExit -ExecutionPolicy Bypass -File {{script}}',
  },
  {
    name: "Windows Terminal with PowerShell 7",
    platform: "win32",
    binary: "wt.exe",
    template: "wt.exe -w new pwsh.exe -NoLogo -NoExit -ExecutionPolicy Bypass -File {{script}}",
  },
];

/** The presets for one platform, in the order they are offered. */
export function presetsFor(platform: string): TerminalPreset[] {
  const wanted = platform === "darwin" || platform === "win32" ? platform : "linux";
  return TERMINAL_PRESETS.filter((preset) => preset.platform === wanted);
}

/** The preset a terminal setting matches, if any. An empty setting matches the platform's default. */
export function matchPreset(setting: string, platform: string): TerminalPreset | null {
  const value = setting.trim() || defaultTerminal(platform);
  return presetsFor(platform).find((preset) => preset.template === value) ?? null;
}

export function defaultTerminal(platform: string): string {
  if (platform === "darwin") return "open -a Terminal {{script}}";
  if (platform === "win32") return WINDOWS_POWERSHELL;
  return "x-terminal-emulator -e {{script}}";
}
