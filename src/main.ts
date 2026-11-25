import { Notice, Plugin, TFile, TFolder, debounce, type Menu, type TAbstractFile } from "obsidian";
import { AUDIENCES, resolveAudience, type Audience, type FolderRule, type Resolution } from "./audience";
import { AUDIENCE_LABEL } from "./labels";
import { AudienceSettingTab, DEFAULT_SETTINGS, type AudienceSettings } from "./settings";
import { AudienceView, VIEW_TYPE } from "./view";

export default class AudiencePlugin extends Plugin {
  settings: AudienceSettings = structuredClone(DEFAULT_SETTINGS);

  private readonly refreshViews = debounce(
    () => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view instanceof AudienceView) leaf.view.render();
      }
    },
    300,
    true,
  );

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE, (leaf) => new AudienceView(leaf, this));
    this.addSettingTab(new AudienceSettingTab(this.app, this));
    this.addRibbonIcon("users", "Open Audience", () => void this.openView());

    this.addCommand({ id: "open", name: "Open the Audience tab", callback: () => void this.openView() });
    for (const audience of AUDIENCES) {
      this.addNoteCommand(`mark-${audience}`, `Mark this note: ${AUDIENCE_LABEL[audience]}`, audience);
    }
    this.addNoteCommand("clear", "Remove the audience mark from this note", null);

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => this.addMenuItems(menu, file)));

    this.registerEvent(this.app.metadataCache.on("changed", this.refreshViews));
    this.registerEvent(this.app.metadataCache.on("resolved", this.refreshViews));
    this.registerEvent(this.app.vault.on("create", this.refreshViews));
    this.registerEvent(this.app.vault.on("delete", (file) => void this.onDelete(file)));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => void this.onRename(file, oldPath)));
  }

  /** Who a file is for: its own property, then the closest folder rule, then unsorted. */
  resolve(file: TFile): Resolution {
    const frontmatter = file.extension === "md" ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
    return resolveAudience(frontmatter?.[this.settings.property], file.path, this.settings.rules);
  }

  /** Writes the property into a note, or removes it when audience is null. */
  async setAudience(file: TFile, audience: Audience | null): Promise<void> {
    const { property } = this.settings;
    try {
      await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
        if (audience === null) delete frontmatter[property];
        else frontmatter[property] = audience;
      });
    } catch (error) {
      console.error("Audience: could not update", file.path, error);
      new Notice(`Audience could not update “${file.basename}”. Its properties may contain a typo.`);
    }
  }

  getFolderRule(folder: string): FolderRule | undefined {
    return this.settings.rules.find((rule) => rule.scope === "path" && rule.folder === folder);
  }

  /** Sets the rule for one exact folder, or removes it when audience is null. */
  async setFolderRule(folder: string, audience: Audience | null): Promise<void> {
    const rules = this.settings.rules.filter((rule) => !(rule.scope === "path" && rule.folder === folder));
    if (audience !== null) rules.push({ folder, scope: "path", audience });
    this.settings.rules = rules;
    await this.saveSettings();
  }

  async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<AudienceSettings> | null;
    this.settings = { ...structuredClone(DEFAULT_SETTINGS), ...saved };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.refreshViews();
  }

  private async openView(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf = existing ?? workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
  }

  private addNoteCommand(id: string, name: string, audience: Audience | null): void {
    this.addCommand({
      id,
      name,
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.setAudience(file, audience);
        return true;
      },
    });
  }

  private addMenuItems(menu: Menu, file: TAbstractFile): void {
    if (file instanceof TFile && file.extension === "md") {
      const current = this.resolve(file);
      for (const audience of AUDIENCES) {
        menu.addItem((item) =>
          item
            .setSection("audience")
            .setTitle(`Audience: ${AUDIENCE_LABEL[audience]}`)
            .setChecked(current.source === "property" && current.audience === audience)
            .onClick(() => void this.setAudience(file, audience)),
        );
      }
      if (current.source === "property") {
        menu.addItem((item) =>
          item
            .setSection("audience")
            .setTitle("Audience: remove mark")
            .onClick(() => void this.setAudience(file, null)),
        );
      }
    } else if (file instanceof TFolder && !file.isRoot()) {
      const current = this.getFolderRule(file.path);
      for (const audience of AUDIENCES) {
        menu.addItem((item) =>
          item
            .setSection("audience")
            .setTitle(`Audience for whole folder: ${AUDIENCE_LABEL[audience]}`)
            .setChecked(current?.audience === audience)
            .onClick(() => void this.setFolderRule(file.path, audience)),
        );
      }
      if (current) {
        menu.addItem((item) =>
          item
            .setSection("audience")
            .setTitle("Audience for whole folder: remove rule")
            .onClick(() => void this.setFolderRule(file.path, null)),
        );
      }
    }
  }

  /** Keeps exact-folder rules pointing at the right place when a folder is renamed or moved. */
  private async onRename(file: TAbstractFile, oldPath: string): Promise<void> {
    if (!(file instanceof TFolder)) {
      this.refreshViews();
      return;
    }
    let changed = false;
    for (const rule of this.settings.rules) {
      if (rule.scope !== "path") continue;
      if (rule.folder === oldPath) {
        rule.folder = file.path;
        changed = true;
      } else if (rule.folder.startsWith(`${oldPath}/`)) {
        rule.folder = file.path + rule.folder.slice(oldPath.length);
        changed = true;
      }
    }
    if (changed) await this.saveSettings();
    else this.refreshViews();
  }

  private async onDelete(file: TAbstractFile): Promise<void> {
    if (file instanceof TFolder) {
      const kept = this.settings.rules.filter(
        (rule) => rule.scope !== "path" || (rule.folder !== file.path && !rule.folder.startsWith(`${file.path}/`)),
      );
      if (kept.length !== this.settings.rules.length) {
        this.settings.rules = kept;
        await this.saveSettings();
        return;
      }
    }
    this.refreshViews();
  }
}
