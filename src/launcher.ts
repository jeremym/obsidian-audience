import { FileSystemAdapter, Notice, Platform } from "obsidian";
import {
  WHERE_LABEL,
  commandSignature,
  environmentSignature,
  findProject,
  projectSignature,
  type LaunchCommand,
  type ProjectLink,
} from "./config.ts";
import { ancestorsOf } from "./files.ts";
import {
  abbreviateHome,
  buildScript,
  buildWindowsScript,
  defaultBranch,
  defaultTerminal,
  expandHome,
  fillTemplate,
  isGitFolder,
  isValidBranch,
  powershellQuote,
  kebab,
  presetsFor,
  windowsPathQuote,
  type LaunchPlan,
  type TerminalPreset,
} from "./launch-core.ts";
import type AudiencePlugin from "./main";
import { askText, confirm } from "./modals";

export interface LaunchContext {
  /** Vault folder the action was started from. "" is the vault root. */
  folder: string;
  /** Vault path of the file the action was started from, if any. */
  file?: string;
  prompt?: string;
}

// Node is only present in the desktop app, so these are loaded when first needed, never at start-up.
function node(): {
  fs: typeof import("node:fs");
  os: typeof import("node:os");
  path: typeof import("node:path");
  spawn: typeof import("node:child_process").spawn;
} {
  return {
    fs: require("fs") as typeof import("node:fs"),
    os: require("os") as typeof import("node:os"),
    path: require("path") as typeof import("node:path"),
    spawn: (require("child_process") as typeof import("node:child_process")).spawn,
  };
}

/** The user's home folder. Loads only Node's "os" module, so it is safe wherever a path is shown. */
function homeDir(): string {
  return (require("os") as typeof import("node:os")).homedir();
}

/** Starts commands in a terminal window, and manages which project folder each vault folder is linked to. */
export class Launcher {
  constructor(private readonly plugin: AudiencePlugin) {}

  /** Null when launching works here, otherwise the reason it does not. */
  unavailableReason(): string | null {
    // isMobile as well, so Obsidian's mobile emulation on a computer behaves like a phone.
    if (!Platform.isDesktopApp || Platform.isMobile) return "Starting an AI only works in the desktop app.";
    if (!(this.plugin.app.vault.adapter instanceof FileSystemAdapter)) return "This vault is not stored on disk.";
    return null;
  }

  vaultPath(): string | null {
    const { adapter } = this.plugin.app.vault;
    return adapter instanceof FileSystemAdapter ? adapter.getBasePath() : null;
  }

  /** The absolute path on disk for a vault folder or file. */
  absolute(vaultRelative: string): string | null {
    const { adapter } = this.plugin.app.vault;
    if (!(adapter instanceof FileSystemAdapter)) return null;
    return vaultRelative === "" ? adapter.getBasePath() : adapter.getFullPath(vaultRelative);
  }

  /**
   * The terminal presets for this computer, split into the ones that are installed and the rest.
   * macOS: looks for the app in the usual Applications folders. Linux and Windows: looks for the program on the PATH
   * (on Windows also where Windows Terminal and PowerShell 7 are usually installed).
   */
  terminalPresets(): { installed: TerminalPreset[]; missing: TerminalPreset[] } {
    const presets = presetsFor(process.platform);
    if (this.unavailableReason() !== null) return { installed: [], missing: presets };
    const { fs, path } = node();
    const home = homeDir();
    const appFolders = ["/Applications", "/Applications/Utilities", "/System/Applications/Utilities", path.join(home, "Applications")];
    const extra = Platform.isWin
      ? [
          path.join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WindowsApps"),
          path.join(process.env.ProgramFiles ?? "C:\\Program Files", "PowerShell", "7"),
          path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0"),
        ]
      : ["/usr/bin", "/usr/local/bin", "/bin"];
    const pathFolders = (process.env.PATH ?? "").split(path.delimiter).concat(extra);
    const found = (preset: TerminalPreset): boolean => {
      if (preset.app) return appFolders.some((folder) => fs.existsSync(path.join(folder, `${preset.app}.app`)));
      if (preset.binary) return pathFolders.some((folder) => folder && fs.existsSync(path.join(folder, preset.binary ?? "")));
      return false;
    };
    const installed = presets.filter(found);
    return { installed, missing: presets.filter((preset) => !installed.includes(preset)) };
  }

  /** The full path of the project folder a vault folder is linked to, or null when it has none. */
  projectPath(folder: string): string | null {
    const link = findProject(folder, this.plugin.settings.projects);
    return link ? expandHome(link.path, homeDir()) : null;
  }

  /**
   * Whether worktree buttons make sense for a vault folder. True when it has no linked project yet (clicking asks
   * for one), or its project is kept in git. False when the linked project folder is not a git folder.
   */
  canMakeWorktree(folder: string): boolean {
    const project = this.projectPath(folder);
    if (project === null) return true;
    const fs = require("fs") as typeof import("node:fs");
    return isGitFolder(project, fs.existsSync);
  }

  async run(command: LaunchCommand, context: LaunchContext): Promise<void> {
    const reason = this.unavailableReason();
    const vault = this.vaultPath();
    if (reason !== null || vault === null) {
      new Notice(reason ?? "This vault is not stored on disk.");
      return;
    }
    if (!command.run.trim()) {
      new Notice(`“${command.name}” has no command to run. Add one in Settings → Audience.`);
      return;
    }

    const { fs, os, path, spawn } = node();
    const { settings } = this.plugin;
    const folderPath = context.folder === "" ? vault : path.join(vault, context.folder);

    let link = findProject(context.folder, settings.projects);
    if (command.where !== "vault" && !link) {
      link = await this.linkProject(context.folder);
      if (!link) return;
    }
    const projectPath = link ? expandHome(link.path, os.homedir()) : "";
    const cwd = command.where === "vault" ? folderPath : projectPath;
    if (!fs.existsSync(cwd)) {
      new Notice(`This folder does not exist: ${cwd}`);
      return;
    }

    const runLine = fillTemplate(
      command.run,
      {
        folder: folderPath,
        project: projectPath,
        vault,
        file: context.file ? path.join(vault, context.file) : "",
        prompt: context.prompt ?? "",
      },
      // On Windows the command runs in PowerShell, which quotes differently.
      Platform.isWin ? powershellQuote : true,
    );
    const terminal = settings.terminal || defaultTerminal(process.platform);

    const needed = [environmentSignature(settings), commandSignature(command)];
    if (command.where !== "vault" && link) needed.push(projectSignature(link));
    if (needed.some((signature) => !this.plugin.isApproved(signature))) {
      const approved = await confirm(this.plugin.app, {
        title: "Approve this command?",
        intro:
          "This was added or changed outside the settings screen, for example by an AI editing the config note. " +
          "Check it before it runs. You will not be asked again unless it changes.",
        details: [
          { label: "Button", value: command.name },
          { label: "Runs", value: runLine },
          { label: "Where", value: `${WHERE_LABEL[command.where]}: ${cwd}` },
          { label: "Opened with", value: terminal },
          ...(command.where === "worktree" ? [{ label: "Worktrees go to", value: settings.worktreePath }] : []),
        ],
        confirmText: "Approve and run",
      });
      if (!approved) return;
      await this.plugin.approve(needed);
    }

    const plan: LaunchPlan = { cwd, run: runLine, title: command.name };
    if (command.where === "worktree") {
      // Checked before asking for a branch name, so nobody names a branch for a worktree that cannot be made.
      if (!isGitFolder(projectPath, fs.existsSync)) {
        new Notice(
          `${abbreviateHome(projectPath, os.homedir())} is not a git repository, so a worktree cannot be made there. ` +
            "Start the AI in the project instead, or turn the folder into a repository first (git init).",
          10000,
        );
        return;
      }
      const answer = await askText(this.plugin.app, {
        title: "New worktree",
        description:
          "A worktree is a separate working copy of the project on its own branch. Name the new branch. " +
          "Use letters, numbers, dashes and slashes.",
        value: defaultBranch(new Date()),
        confirmText: "Create and start",
        validate: (value) => (isValidBranch(value) ? null : "That name will not work as a branch name."),
      });
      if (!answer) return;
      const worktreePath = fillTemplate(
        settings.worktreePath,
        { project: projectPath, projectName: path.basename(projectPath), branch: answer.value },
        false,
      );
      if (!path.isAbsolute(worktreePath)) {
        new Notice("The worktree location must be a full path. Check “Worktree location” in Settings → Audience.");
        return;
      }
      plan.worktree = { project: projectPath, path: worktreePath, branch: answer.value };
    }

    try {
      const windows = Platform.isWin;
      const scriptPath = path.join(os.tmpdir(), `audience-${Date.now()}.${windows ? "ps1" : "command"}`);
      fs.writeFileSync(scriptPath, windows ? buildWindowsScript(plan) : buildScript(plan), { mode: 0o700 });
      // On Windows, cmd.exe reads the terminal line, so the script path gets double quotes there.
      const line = fillTemplate(terminal, { script: scriptPath }, windows ? windowsPathQuote : true);
      const child = spawn(line, { shell: true, detached: true, stdio: "ignore", windowsHide: true });
      child.on("error", (error) => {
        console.error("Audience: could not open a terminal", error);
        new Notice("Audience could not open a terminal. Check “Terminal” in Settings → Audience.");
      });
      child.unref();
      new Notice(`Starting “${command.name}” in ${abbreviateHome(plan.worktree?.path ?? cwd, os.homedir())}`);
    } catch (error) {
      console.error("Audience: launch failed", error);
      new Notice("Audience could not start the command. See the developer console for details.");
    }
  }

  /** Asks which folder on disk belongs to a vault folder, and saves the answer. */
  async linkProject(folder: string): Promise<ProjectLink | null> {
    if (this.unavailableReason() !== null) {
      new Notice("Linking a project folder only works in the desktop app.");
      return null;
    }
    const { fs, os, path } = node();
    const home = os.homedir();
    const { settings } = this.plugin;

    // Offer the top-level folder first: a project usually owns its whole vault folder.
    const choices = ancestorsOf(folder)
      .filter((ancestor) => ancestor !== "")
      .reverse();
    if (choices.length === 0) {
      new Notice("Pick a folder first. The vault root cannot be linked to a project.");
      return null;
    }
    const existing = findProject(folder, settings.projects);
    const firstChoice = existing?.folder ?? choices[0] ?? folder;

    const guess = (vaultFolder: string): string => {
      if (!settings.projectsRoot) return "";
      const root = expandHome(settings.projectsRoot, home);
      const name = path.basename(vaultFolder);
      const found = [kebab(name), name].map((candidate) => path.join(root, candidate)).find((p) => fs.existsSync(p));
      return found ? abbreviateHome(found, home) : "";
    };

    const answer = await askText(this.plugin.app, {
      title: "Link a project folder",
      description:
        "The folder on your disk that holds this project’s real code. “Start an AI in the project” opens there. " +
        "You can start the path with ~ for your home folder.",
      value: existing?.path ?? guess(firstChoice),
      placeholder: "~/Projects/my-project",
      confirmText: "Save link",
      choice: {
        label: "Vault folder",
        description: "The link covers this folder and every folder inside it.",
        options: choices,
        value: firstChoice,
      },
      browse: { label: "Choose folder…", pick: () => pickFolder(home) },
      validate: (value) => {
        if (!value) return "Enter the folder’s path.";
        const full = expandHome(value, home);
        if (!path.isAbsolute(full)) return "Enter a full path, starting with / or ~.";
        if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) return "That folder does not exist.";
        return null;
      },
    });
    if (!answer) return null;

    const link: ProjectLink = { folder: answer.choice, path: abbreviateHome(expandHome(answer.value, home), home) };
    await this.plugin.update((current) => {
      current.projects = [...current.projects.filter((item) => item.folder !== link.folder), link];
    });
    new Notice(`Linked “${link.folder}” to ${link.path}`);
    return link;
  }

  openInDefaultApp(vaultPath: string): void {
    const app = this.plugin.app as unknown as { openWithDefaultApp?: (path: string) => void };
    if (Platform.isDesktopApp && app.openWithDefaultApp) app.openWithDefaultApp(vaultPath);
    else new Notice("Opening a file in another app only works in the desktop app.");
  }

  /** Opens a folder on disk in Finder (or the file manager), showing what is inside it. Takes a full path. */
  async openFolder(fullPath: string): Promise<void> {
    if (!Platform.isDesktopApp) {
      new Notice("Opening a folder only works in the desktop app.");
      return;
    }
    const { shell } = require("electron") as { shell: { openPath: (path: string) => Promise<string> } };
    const failure = await shell.openPath(fullPath);
    if (failure) new Notice(`Could not open ${abbreviateHome(fullPath, homeDir())}: ${failure}`);
  }

  /** Puts a full path on the clipboard, and says so. */
  async copyPath(fullPath: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(fullPath);
      new Notice(`Copied: ${fullPath}`);
    } catch (error) {
      console.error("Audience: could not copy", error);
      new Notice("Could not copy to the clipboard.");
    }
  }

  showInFileManager(vaultPath: string): void {
    const app = this.plugin.app as unknown as { showInFolder?: (path: string) => void };
    if (Platform.isDesktopApp && app.showInFolder) app.showInFolder(vaultPath);
    else new Notice("Showing a file in its folder only works in the desktop app.");
  }
}

/** “Show in Finder” on a Mac, and the equivalent wording elsewhere. */
export function fileManagerLabel(): string {
  if (Platform.isMacOS) return "Show in Finder";
  return Platform.isWin ? "Show in Explorer" : "Show in file manager";
}

interface OpenDialogResult {
  canceled: boolean;
  filePaths: string[];
}

async function pickFolder(startAt: string): Promise<string | null> {
  try {
    const electron = require("electron") as {
      remote?: { dialog: { showOpenDialog: (options: object) => Promise<OpenDialogResult> } };
    };
    const result = await electron.remote?.dialog.showOpenDialog({
      defaultPath: startAt,
      properties: ["openDirectory", "createDirectory"],
    });
    return result && !result.canceled ? (result.filePaths[0] ?? null) : null;
  } catch (error) {
    console.error("Audience: folder picker unavailable", error);
    new Notice("The folder picker is not available here. Type the path instead.");
    return null;
  }
}
