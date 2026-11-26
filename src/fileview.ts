import { ItemView, Platform, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { PREVIEW_LIMIT_BYTES, baseName, formatSize, parentOf } from "./files.ts";
import { fileManagerLabel } from "./launcher";
import type AudiencePlugin from "./main";
import { renderLaunchButtons } from "./ui";

export const FILE_VIEW_TYPE = "audience-file";

/** A read-only look at a text file Obsidian will not open itself, with the actions for its folder. */
export class FilePreviewView extends ItemView {
  private path = "";

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: AudiencePlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return FILE_VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.path ? baseName(this.path) : "File";
  }

  getIcon(): string {
    return "file-code";
  }

  getState(): Record<string, unknown> {
    return { path: this.path };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const path = (state as { path?: unknown } | null)?.path;
    if (typeof path === "string") {
      this.path = path;
      await this.renderFile();
    }
    await super.setState(state, result);
  }

  /** Rebuilds the action buttons after a settings change, and picks up edits made on disk. */
  refresh(): void {
    if (this.path) void this.renderFile();
  }

  private async renderFile(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("audience-file");
    const { path } = this;

    const header = root.createDiv({ cls: "audience-file-header" });
    header.createEl("h2", { cls: "audience-file-title", text: baseName(path) });
    header.createDiv({ cls: "audience-file-path", text: path });

    if (Platform.isDesktopApp && !Platform.isMobile) {
      const actions = header.createDiv({ cls: "audience-actions" });
      const open = actions.createEl("button", {
        text: "Open in its app",
        attr: { "aria-label": "Open this file in the app your computer normally uses for it, where you can edit it" },
      });
      open.addEventListener("click", () => this.plugin.launcher.openInDefaultApp(path));
      const reveal = actions.createEl("button", { text: fileManagerLabel() });
      reveal.addEventListener("click", () => this.plugin.launcher.showInFileManager(path));
    }
    renderLaunchButtons(this.plugin, header, { folder: parentOf(path), file: path });

    const { adapter } = this.app.vault;
    try {
      const stat = await adapter.stat(path);
      if (!stat) {
        root.createEl("p", { cls: "audience-empty", text: "This file is no longer there." });
        return;
      }
      if (stat.size > PREVIEW_LIMIT_BYTES) {
        root.createEl("p", {
          cls: "audience-empty",
          text: `This file is ${formatSize(stat.size)}, which is too large to preview here. Use “Open in its app”.`,
        });
        return;
      }
      const text = await adapter.read(path);
      if (text.includes("\u0000")) {
        root.createEl("p", { cls: "audience-empty", text: "This is not a text file. Use “Open in its app”." });
        return;
      }
      root.createEl("p", { cls: "audience-hint", text: "Read-only preview. To change it, open it in its app or start an AI." });
      root.createEl("pre", { cls: "audience-file-body" }).createEl("code", { text });
    } catch (error) {
      console.error("Audience: could not read", path, error);
      root.createEl("p", { cls: "audience-empty", text: "Audience could not read this file." });
    }
  }
}
