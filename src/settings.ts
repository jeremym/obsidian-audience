import { PluginSettingTab, Setting, type App } from "obsidian";
import { AUDIENCE_LABEL } from "./labels";
import { AUDIENCES, type Audience, type FolderRule } from "./audience";
import type AudiencePlugin from "./main";

export interface AudienceSettings {
  /** The frontmatter property the standard uses. */
  property: string;
  rules: FolderRule[];
}

export const DEFAULT_PROPERTY = "audience";

export const DEFAULT_SETTINGS: AudienceSettings = {
  property: DEFAULT_PROPERTY,
  rules: [{ folder: "for-the-human", scope: "name", audience: "human" }],
};

export class AudienceSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: AudiencePlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    const { settings } = this.plugin;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Property name")
      .setDesc(
        "The property at the top of a note that says who it is for. Allowed values: human, ai, both. " +
          "Leave this as “audience” unless your vault already uses that name for something else.",
      )
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_PROPERTY)
          .setValue(settings.property)
          .onChange(async (value) => {
            settings.property = value.trim() || DEFAULT_PROPERTY;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Folder rules")
      .setHeading()
      .setDesc(
        "A folder rule sets the audience for every file in a folder that does not say otherwise. " +
          "A note’s own property always wins, and the rule on the closest folder beats one higher up.",
      );

    settings.rules.forEach((rule, index) => {
      new Setting(containerEl)
        .addText((text) =>
          text
            .setPlaceholder(rule.scope === "path" ? "Folder/Subfolder" : "folder-name")
            .setValue(rule.folder)
            .onChange(async (value) => {
              rule.folder = value;
              await this.plugin.saveSettings();
            }),
        )
        .addDropdown((dropdown) =>
          dropdown
            .addOption("path", "This exact folder")
            .addOption("name", "Any folder with this name")
            .setValue(rule.scope)
            .onChange(async (value) => {
              rule.scope = value === "name" ? "name" : "path";
              await this.plugin.saveSettings();
            }),
        )
        .addDropdown((dropdown) => {
          for (const audience of AUDIENCES) dropdown.addOption(audience, AUDIENCE_LABEL[audience]);
          dropdown.setValue(rule.audience).onChange(async (value) => {
            rule.audience = value as Audience;
            await this.plugin.saveSettings();
          });
        })
        .addExtraButton((button) =>
          button
            .setIcon("trash-2")
            .setTooltip("Remove this rule")
            .onClick(async () => {
              settings.rules.splice(index, 1);
              await this.plugin.saveSettings();
              this.display();
            }),
        );
    });

    new Setting(containerEl).addButton((button) =>
      button.setButtonText("Add folder rule").onClick(async () => {
        settings.rules.push({ folder: "", scope: "path", audience: "ai" });
        await this.plugin.saveSettings();
        this.display();
      }),
    );
  }
}
