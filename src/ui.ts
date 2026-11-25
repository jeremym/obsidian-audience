import { WHERE_LABEL, commandSignature, findProject } from "./config.ts";
import type { LaunchContext } from "./launcher";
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

  const commands = settings.commands.filter((command) => command.name.trim() !== "");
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

  if (context.folder === "") return;
  const link = findProject(context.folder, settings.projects);
  const row = container.createDiv({ cls: "audience-project" });
  if (link) {
    row.createSpan({ cls: "audience-actions-label", text: "Project:" });
    row.createEl("code", { text: link.path });
    const change = row.createEl("button", {
      text: "Change",
      attr: { "aria-label": `Change which folder on disk “${link.folder}” is linked to` },
    });
    change.addEventListener("click", () => void launcher.linkProject(context.folder));
  } else {
    const add = row.createEl("button", {
      text: "Link a project folder",
      attr: { "aria-label": "Say which folder on your disk holds this project’s code" },
    });
    add.addEventListener("click", () => void launcher.linkProject(context.folder));
  }
}
