import { WHERE_LABEL, commandSignature, findProject } from "./config.ts";
import { fileManagerLabel, type LaunchContext } from "./launcher";
import type AudiencePlugin from "./main";

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

/** "2 hours ago", "yesterday", "3 months ago". */
export function timeAgo(timestamp: number): string {
  if (timestamp <= 0) return "";
  const elapsed = Date.now() - timestamp;
  for (const [unit, size] of UNITS) {
    if (elapsed >= size) return RELATIVE.format(-Math.floor(elapsed / size), unit);
  }
  return "just now";
}

/**
 * The “Start an AI” buttons and the linked project for one folder.
 * Shared by the Audience tab and the file preview, so both behave the same.
 */
export function renderLaunchButtons(plugin: AudiencePlugin, container: HTMLElement, context: LaunchContext): void {
  const { settings, launcher } = plugin;
  if (launcher.unavailableReason() !== null) return;

  // Worktrees need git. When the linked project is not kept in git, its worktree buttons are left out.
  const worktrees = launcher.canMakeWorktree(context.folder);
  const commands = settings.commands.filter(
    (command) => command.name.trim() !== "" && (command.where !== "worktree" || worktrees),
  );
  if (commands.length > 0) {
    const row = container.createDiv({ cls: "audience-actions" });
    row.createSpan({ cls: "audience-actions-label", text: "Start an AI:" });
    for (const command of commands) {
      const pending = !plugin.isApproved(commandSignature(command));
      const tooltip = [command.help, WHERE_LABEL[command.where] + ".", pending ? "Needs your approval first." : ""]
        .filter(Boolean)
        .join(" ");
      const button = row.createEl("button", {
        text: pending ? `${command.name} (needs approval)` : command.name,
        attr: { "aria-label": tooltip },
      });
      button.addEventListener("click", () => void launcher.run(command, context));
    }
  }

  renderFolderButtons(plugin, container, context.folder);
  renderProjectButtons(plugin, container, context.folder);
}

/** “Open folder” and “Copy folder path” for one vault folder. Desktop only, because both need the folder on disk. */
export function renderFolderButtons(plugin: AudiencePlugin, container: HTMLElement, folder: string): void {
  const { launcher } = plugin;
  if (launcher.unavailableReason() !== null) return;
  const full = launcher.absolute(folder);
  if (full === null) return;
  const name = folder === "" ? "the vault" : `“${folder}”`;

  const row = container.createDiv({ cls: "audience-actions" });
  row.createSpan({ cls: "audience-actions-label", text: folder === "" ? "Vault folder:" : "This folder:" });
  const open = row.createEl("button", {
    text: "Open folder",
    attr: { "aria-label": `Open ${name} in ${fileManagerName()} to see everything in it` },
  });
  open.addEventListener("click", () => void launcher.openFolder(full));
  const copy = row.createEl("button", {
    text: "Copy folder path",
    attr: { "aria-label": `Copy the full path of ${name} on your disk: ${full}` },
  });
  copy.addEventListener("click", () => void launcher.copyPath(full));
}

/** The linked project folder for a vault folder, with buttons to open it, copy its path, or change it. */
export function renderProjectButtons(plugin: AudiencePlugin, container: HTMLElement, folder: string): void {
  const { settings, launcher } = plugin;
  if (folder === "" || launcher.unavailableReason() !== null) return;
  const link = findProject(folder, settings.projects);
  const row = container.createDiv({ cls: "audience-project" });
  if (!link) {
    const add = row.createEl("button", {
      text: "Link a project folder",
      attr: { "aria-label": "Say which folder on your disk holds this project’s code" },
    });
    add.addEventListener("click", () => void launcher.linkProject(folder));
    return;
  }

  row.createSpan({ cls: "audience-actions-label", text: "Project:" });
  row.createEl("code", { text: link.path });
  const full = launcher.projectPath(folder) ?? link.path;
  const open = row.createEl("button", {
    text: "Open project folder",
    attr: { "aria-label": `Open ${link.path} in ${fileManagerName()}` },
  });
  open.addEventListener("click", () => void launcher.openFolder(full));
  const copy = row.createEl("button", {
    text: "Copy project path",
    attr: { "aria-label": `Copy the full path of the project folder: ${full}` },
  });
  copy.addEventListener("click", () => void launcher.copyPath(full));
  const change = row.createEl("button", {
    text: "Change",
    attr: { "aria-label": `Change which folder on disk “${link.folder}” is linked to` },
  });
  change.addEventListener("click", () => void launcher.linkProject(folder));
  if (!launcher.canMakeWorktree(folder)) {
    row.createSpan({
      cls: "audience-note",
      text: "Not in git, so worktree buttons are hidden",
      attr: {
        "aria-label":
          "This project folder is not kept in git, which is fine. Buttons that start an AI in a new worktree need " +
          "git, so they are hidden here. Everything else works as usual.",
      },
    });
  }
}

function fileManagerName(): string {
  return fileManagerLabel().replace(/^Show in /, "");
}
