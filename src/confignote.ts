import { Notice, TFile, normalizePath, parseYaml, stringifyYaml } from "obsidian";
import { extractSettingsBlock, renderConfigNote, sanitizeSettings } from "./config.ts";
import { parentOf } from "./files.ts";
import type AudiencePlugin from "./main";

/**
 * Keeps the config note and the plugin's settings in step.
 * Settings changed in Obsidian are written to the note. A note edited by hand,
 * or by an AI, is read back in. Approval of commands is never taken from the note.
 */
export class ConfigNote {
  /** What the plugin last wrote, so its own writes are not mistaken for someone else's edit. */
  private lastWritten: string | null = null;
  private warned = false;

  constructor(private readonly plugin: AudiencePlugin) {}

  get path(): string {
    return normalizePath(this.plugin.configPath);
  }

  private file(): TFile | null {
    const file = this.plugin.app.vault.getAbstractFileByPath(this.path);
    return file instanceof TFile ? file : null;
  }

  /** At start-up: the note wins if it exists, otherwise it is created from the current settings. */
  async load(): Promise<void> {
    const file = this.file();
    if (file) await this.readFrom(file);
    else await this.write();
  }

  async write(): Promise<void> {
    const { vault } = this.plugin.app;
    const content = renderConfigNote(this.plugin.settings, stringifyYaml(this.plugin.settings));
    this.lastWritten = content;
    try {
      const file = this.file();
      if (file) {
        if ((await vault.read(file)) !== content) await vault.modify(file, content);
        return;
      }
      const folder = parentOf(this.path);
      if (folder && !vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
      await vault.create(this.path, content);
    } catch (error) {
      console.error("Audience: could not write the config note", error);
      new Notice(`Audience could not write its config note at “${this.path}”.`);
    }
  }

  /** Called whenever any file changes. Ignores everything except an outside edit to the config note. */
  async onModify(file: TFile): Promise<void> {
    if (file.path === this.path) await this.readFrom(file);
  }

  private async readFrom(file: TFile): Promise<void> {
    const content = await this.plugin.app.vault.read(file);
    if (content === this.lastWritten) return;

    const block = extractSettingsBlock(content);
    if (block === null) {
      this.warn("its Settings block is missing");
      return;
    }
    let parsed: unknown;
    try {
      parsed = parseYaml(block);
    } catch {
      this.warn("its Settings block has a mistake in it");
      return;
    }

    this.warned = false;
    await this.plugin.applyFromNote(sanitizeSettings(parsed));
    await this.write();
  }

  private warn(problem: string): void {
    if (this.warned) return;
    this.warned = true;
    new Notice(`Audience is keeping its previous settings because ${problem} in “${this.path}”.`, 8000);
  }
}
