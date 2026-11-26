import {
  Platform,
  PluginSettingTab,
  Setting,
  type App,
  type ColorComponent,
  type DropdownComponent,
  type TextAreaComponent,
  type ToggleComponent,
} from "obsidian";
import { AUDIENCES, type Audience } from "./audience.ts";
import { BADGE_LABEL, BADGE_PRESETS, isHexColor } from "./color.ts";
import {
  DEFAULT_PROPERTY,
  WHERES,
  WHERE_LABEL,
  commandSignature,
  defaultIgnore,
  defaultSettings,
  environmentSignature,
  projectSignature,
  walkthroughSignature,
  type Where,
} from "./config.ts";
import {
  FLAGGABLE_KINDS,
  KIND_LABEL,
  formatIgnore,
  kindPatterns,
  kindState,
  parseIgnore,
  setKindFlagged,
  type Kind,
  type KindState,
} from "./files.ts";
import { HELP, type HelpBlock, type HelpKey, type HelpTopic } from "./help";
import { AUDIENCE_LABEL } from "./labels";
import { defaultTerminal, fillTemplate, matchPreset } from "./launch-core.ts";
import type AudiencePlugin from "./main";

const CUSTOM_COLOR = "custom";

/** What each kind of file is, in a few words. The “?” beside each switch lists every extension. */
const KIND_HELP: Record<Kind, string> = {
  note: "",
  script: "Code, such as .py, .sh and .js files.",
  data: "Structured data, such as .json, .csv and .yaml files.",
  database: "Database files, such as .db and .sqlite.",
  document: "PDFs, Word, Excel, plain text and similar.",
  archive: "Compressed bundles, such as .zip.",
  media: "Images, audio and video. Off to begin with, because notes often have many attachments.",
  other: "",
};

export class AudienceSettingTab extends PluginSettingTab {
  /** The switches and the list they edit, kept so that changing one can update the other on the spot. */
  private readonly kindRows = new Map<Kind, { setting: Setting; toggle: ToggleComponent }>();
  private ignoreArea: TextAreaComponent | null = null;
  /** True while this screen is setting a control itself, so that is not mistaken for the user's change. */
  private syncing = false;
  private advancedOpen = false;

  constructor(
    app: App,
    private readonly plugin: AudiencePlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    const scrollTop = containerEl.scrollTop;
    containerEl.empty();
    containerEl.addClass("audience-settings");
    // Obsidian may show its settings in a window of their own, which needs the badge colour too.
    this.plugin.applyBadgeColor(containerEl);
    this.kindRows.clear();
    this.ignoreArea = null;

    containerEl.createEl("p", {
      cls: "audience-hint",
      text: "Press the “?” beside any setting for a plain explanation of what it does.",
    });

    this.configNoteSection(containerEl);
    this.flagSection(containerEl);
    this.markerSection(containerEl);
    this.commandSection(containerEl);
    this.projectSection(containerEl);
    this.audienceSection(containerEl);
    this.advancedSection(containerEl);

    containerEl.scrollTop = scrollTop;
  }

  // --- Building blocks ------------------------------------------------------

  private heading(el: HTMLElement, name: string, description: string, help: HelpKey): void {
    this.help(new Setting(el).setName(name).setDesc(description).setHeading(), help);
  }

  /** Adds a “?” beside a setting's name. Pressing it opens the explanation right under the setting. */
  private help(setting: Setting, key: HelpKey | HelpTopic): Setting {
    const topic: HelpTopic = typeof key === "string" ? HELP[key] : key;
    const button = setting.nameEl.createEl("button", {
      cls: "audience-help-button",
      text: "?",
      attr: { type: "button", "aria-label": `Explain “${topic.title}”`, "aria-expanded": "false" },
    });
    const panel = createDiv({ cls: "audience-help" });
    panel.hide();
    setting.settingEl.insertAdjacentElement("afterend", panel);

    let filled = false;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!filled) {
        filled = true;
        renderHelp(panel, topic);
      }
      const open = !panel.isShown();
      panel.toggle(open);
      button.setAttribute("aria-expanded", String(open));
      button.toggleClass("is-active", open);
    });
    return setting;
  }

  /** Shows a warning with an Approve button when something was changed outside this screen. */
  private approval(el: HTMLElement, signature: string, what: string): void {
    if (this.plugin.isApproved(signature)) return;
    new Setting(el)
      .setClass("audience-pending")
      .setName("Needs your approval")
      .setDesc(`${what} was changed outside this screen, so it will not run yet. Read it above, then approve it if it looks right.`)
      .addButton((button) =>
        button
          .setButtonText("Approve")
          .setCta()
          .onClick(async () => {
            await this.plugin.approve([signature]);
            this.display();
          }),
      );
  }

  /** A row whose button adds a new, empty entry to the list above it. */
  private addRow(el: HTMLElement, name: string, description: string, buttonText: string, add: () => void): void {
    new Setting(el)
      .setClass("audience-add-row")
      .setName(name)
      .setDesc(description)
      .addButton((button) => button.setButtonText(buttonText).onClick(add));
  }

  // --- Config note ----------------------------------------------------------

  private configNoteSection(el: HTMLElement): void {
    this.heading(
      el,
      "Config note",
      "Every setting below is also kept in one note in your vault, written so that an AI can read it and explain your setup to you.",
      "configNote",
    );

    this.help(
      new Setting(el)
        .setName("Where the config note lives")
        .setDesc(createFragment((fragment) => {
          fragment.appendText("It is at ");
          fragment.createEl("code", { text: this.plugin.configPath });
          fragment.appendText(" now.");
        }))
        .addButton((button) => button.setButtonText("Open the note").onClick(() => void this.plugin.openConfigNote()))
        .addButton((button) =>
          button.setButtonText("Move it…").onClick(async () => {
            if (await this.plugin.promptMoveConfigNote()) this.display();
          }),
        ),
      "configPath",
    );

    this.help(
      new Setting(el)
        .setName("Walk me through my setup")
        .setDesc("Starts an AI in your vault and asks it to read the config note and explain what is set up.")
        .addButton((button) =>
          button
            .setButtonText("Start the walkthrough")
            .setCta()
            .onClick(() => void this.plugin.walkthrough()),
        ),
      "walkthrough",
    );
  }

  // --- Files to flag --------------------------------------------------------

  private flagSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Files to flag",
      "Folders get a “!” badge when they hold scripts and other files that are easy to miss in Obsidian.",
      "flag",
    );

    this.badgeColorSetting(el);

    for (const kind of FLAGGABLE_KINDS) {
      const state = kindState(kind, settings.ignore);
      const setting = new Setting(el).setName(`Flag ${KIND_LABEL[kind].many}`).setDesc(describeKind(kind, state));
      this.help(setting, {
        title: `Flag ${KIND_LABEL[kind].many}`,
        body: [
          KIND_HELP[kind],
          "When this is on, every file of this kind is flagged with a “!” on its folder. These are the endings it covers:",
          { example: kindPatterns(kind).join("  ") },
          "Switching it off adds all of those to “Names to ignore” below. Switching it on removes them again. " +
            "To skip only some of them, leave this on and type just those into “Names to ignore”.",
        ],
      });
      setting.addToggle((toggle) => {
        toggle.setValue(state.state !== "off").onChange((on) => {
          if (this.syncing) return;
          void this.plugin.update((s) => (s.ignore = setKindFlagged(s.ignore, kind, on)));
          this.syncFlagControls(true);
        });
        this.kindRows.set(kind, { setting, toggle });
      });
    }

    this.help(
      new Setting(el)
        .setName("Names to ignore")
        .setDesc(
          "Anything listed here is skipped. One per line, or several on a line with commas. " +
            "The switches above add and remove entries here, so this list always shows the whole picture.",
        )
        .setClass("audience-wide")
        .addTextArea((area) => {
          this.ignoreArea = area;
          area.inputEl.rows = 12;
          area.setValue(formatIgnore(settings.ignore)).onChange((value) => {
            if (this.syncing) return;
            void this.plugin.update((s) => (s.ignore = parseIgnore(value)));
            // The text is left as typed. Only the switches are brought into line with it.
            this.syncFlagControls(false);
          });
        })
        .addButton((button) =>
          button
            .setButtonText("Restore defaults")
            .setTooltip("Put this list, and the switches above, back to how they were when the plugin was installed")
            .onClick(() => {
              void this.plugin.update((s) => (s.ignore = defaultIgnore()));
              this.syncFlagControls(true);
            }),
        ),
      "ignore",
    );
  }

  /** Brings the switches, and optionally the text box, into line with the ignore list. */
  private syncFlagControls(rewriteText: boolean): void {
    const { ignore } = this.plugin.settings;
    this.syncing = true;
    try {
      for (const [kind, { setting, toggle }] of this.kindRows) {
        const state = kindState(kind, ignore);
        toggle.setValue(state.state !== "off");
        setting.setDesc(describeKind(kind, state));
      }
      if (rewriteText) this.ignoreArea?.setValue(formatIgnore(ignore));
    } finally {
      this.syncing = false;
    }
  }

  private badgeColorSetting(el: HTMLElement): void {
    const { plugin } = this;
    const setting = new Setting(el)
      .setName("Badge colour")
      .setDesc("The colour of the “!” badge. Pick a named colour, or choose your own with the colour box.");
    this.help(setting, "badgeColor");
    setting.controlEl.createSpan({
      cls: "audience-badge audience-badge-preview",
      text: "! 3",
      attr: { "aria-label": "How the badge looks with this colour" },
    });

    let dropdown: DropdownComponent | null = null;
    let picker: ColorComponent | null = null;
    const choose = (color: string): void => {
      void plugin.update((s) => (s.badgeColor = color));
      plugin.applyBadgeColor(this.containerEl);
      this.syncing = true;
      try {
        dropdown?.setValue(isHexColor(color) ? CUSTOM_COLOR : color);
        picker?.setValue(plugin.badgeHex());
      } finally {
        this.syncing = false;
      }
    };

    setting.addDropdown((component) => {
      dropdown = component;
      for (const preset of BADGE_PRESETS) component.addOption(preset, BADGE_LABEL[preset]);
      component.addOption(CUSTOM_COLOR, "A colour I choose");
      component.setValue(isHexColor(plugin.settings.badgeColor) ? CUSTOM_COLOR : plugin.settings.badgeColor);
      component.onChange((value) => {
        if (this.syncing) return;
        // Choosing "a colour I choose" starts from whatever colour is showing now.
        choose(value === CUSTOM_COLOR ? plugin.badgeHex() : value);
      });
    });
    setting.addColorPicker((component) => {
      picker = component;
      component.setValue(plugin.badgeHex()).onChange((value) => {
        if (this.syncing) return;
        choose(value.toLowerCase());
      });
    });
  }

  // --- Folder labels --------------------------------------------------------

  private markerSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Folder labels",
      "A small tag shown beside a folder in the Audience tab when the folder contains certain files. " +
        "For example, “OKF bundle” marks a folder laid out for an AI to navigate.",
      "markers",
    );

    settings.markers.forEach((marker, index) => {
      const box = el.createDiv({ cls: "audience-box audience-marker" });

      new Setting(box)
        .setName("Label")
        .setDesc("The words on the tag.")
        .addText((text) =>
          text
            .setPlaceholder("OKF bundle")
            .setValue(marker.label)
            .onChange((value) => this.plugin.update((s) => this.at(s.markers, index, (m) => (m.label = value)))),
        )
        .addExtraButton((button) =>
          button
            .setIcon("trash-2")
            .setTooltip("Remove this label")
            .onClick(() => this.change((s) => s.markers.splice(index, 1))),
        );

      this.help(
        new Setting(box)
          .setName("Files that must be there")
          .setDesc("File names, separated by commas. A folder gets the label when it contains all of them.")
          .setClass("audience-wide")
          .addText((text) =>
            text
              .setPlaceholder("index.md, log.md")
              .setValue(marker.files.join(", "))
              .onChange((value) =>
                this.plugin.update((s) =>
                  this.at(s.markers, index, (m) => {
                    m.files = value
                      .split(",")
                      .map((file) => file.trim())
                      .filter(Boolean);
                  }),
                ),
              ),
          ),
        "markerFiles",
      );

      new Setting(box)
        .setName("What it means")
        .setDesc("Your own explanation of this label. It is shown when you hold the mouse over the tag, and in the config note.")
        .setClass("audience-wide")
        .setClass("audience-prose")
        .addTextArea((area) => {
          area.inputEl.rows = 3;
          area
            .setValue(marker.help)
            .onChange((value) => this.plugin.update((s) => this.at(s.markers, index, (m) => (m.help = value))));
        });
    });

    this.addRow(
      el,
      "Add a folder label",
      "Adds an empty box above. Give it a label and the files to look for.",
      "Add a label",
      () => this.change((s) => s.markers.push({ label: "", files: [], help: "" }), ".audience-marker"),
    );
  }

  // --- Start-an-AI buttons --------------------------------------------------

  private commandSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Start-an-AI buttons",
      "Each box below is one button. Pressing it opens a terminal window in the right folder and starts an AI tool there. " +
        "The buttons appear behind every “!” badge, in the right-click menu and in the Audience tab.",
      "commands",
    );

    settings.commands.forEach((command, index) => {
      const box = el.createDiv({ cls: "audience-box audience-command" });

      this.help(
        new Setting(box)
          .setName("Button text")
          .setDesc("What the button says. Keep it short.")
          .addText((text) =>
            text
              .setPlaceholder("Claude here")
              .setValue(command.name)
              .onChange((value) => this.plugin.update((s) => this.at(s.commands, index, (c) => (c.name = value)))),
          )
          .addExtraButton((button) =>
            button
              .setIcon("trash-2")
              .setTooltip("Remove this button")
              .onClick(() => this.change((s) => s.commands.splice(index, 1))),
          ),
        "commandName",
      );

      this.help(
        new Setting(box)
          .setName("Where it runs")
          .setDesc("The folder the AI starts in: your notes, the project’s real files, or a fresh copy of the project.")
          .addDropdown((dropdown) => {
            for (const where of WHERES) {
              dropdown.addOption(where, where === "worktree" ? `${WHERE_LABEL[where]} (advanced)` : WHERE_LABEL[where]);
            }
            dropdown
              .setValue(command.where)
              .onChange((value) => this.plugin.update((s) => this.at(s.commands, index, (c) => (c.where = value as Where))));
          }),
        "commandWhere",
      );

      this.help(
        new Setting(box)
          .setName("Command line")
          .setDesc("Exactly what is typed into the terminal window. Usually just the tool’s name, such as “claude” or “codex”.")
          .setClass("audience-wide")
          .addText((text) =>
            text
              .setPlaceholder("claude")
              .setValue(command.run)
              .onChange((value) => this.plugin.update((s) => this.at(s.commands, index, (c) => (c.run = value)))),
          ),
        "commandRun",
      );

      this.help(
        new Setting(box)
          .setName("Help text")
          .setDesc("Your own explanation of what this button does. Shown when you hold the mouse over the button.")
          .setClass("audience-wide")
          .setClass("audience-prose")
          .addTextArea((area) => {
            area.inputEl.rows = 3;
            area
              .setValue(command.help)
              .onChange((value) => this.plugin.update((s) => this.at(s.commands, index, (c) => (c.help = value))));
          }),
        "commandHelp",
      );

      this.approval(box, commandSignature(command), `The command “${command.name}”`);
    });

    this.addRow(
      el,
      "Add another button",
      "Adds an empty box above. Fill in its button text and command line, and the new button appears on every folder, " +
        "next to the ones you already have. Use it to start a different AI tool, or the same tool with different options.",
      "Add a button",
      () => this.change((s) => s.commands.push({ name: "", run: "", where: "vault", help: "" }), ".audience-command"),
    );
  }

  // --- Linked projects ------------------------------------------------------

  private projectSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Linked projects",
      "Says which folder on your disk holds the real files, such as code, for a folder of notes in your vault. " +
        "Buttons set to run “in the linked project folder” open there.",
      "projects",
    );

    this.help(
      new Setting(el)
        .setName("Where your projects usually live")
        .setDesc("Optional. With a folder here, the plugin guesses the link for you. For example ~/Projects.")
        .addText((text) =>
          text
            .setPlaceholder("~/Projects")
            .setValue(settings.projectsRoot)
            .onChange((value) => this.plugin.update((s) => (s.projectsRoot = value.trim()))),
        ),
      "projectsRoot",
    );

    if (settings.projects.length > 0) {
      new Setting(el)
        .setName("Your links")
        .setDesc("In each row: the folder in your vault on the left, the folder on your disk on the right.");
    }

    settings.projects.forEach((link, index) => {
      new Setting(el)
        .setClass("audience-list-row")
        .setClass("audience-project-row")
        .addText((text) =>
          text
            .setPlaceholder("Vault folder, for example My App")
            .setValue(link.folder)
            .onChange((value) => this.plugin.update((s) => this.at(s.projects, index, (p) => (p.folder = value.trim())))),
        )
        .addText((text) =>
          text
            .setPlaceholder("Folder on disk, for example ~/Projects/my-app")
            .setValue(link.path)
            .onChange((value) => this.plugin.update((s) => this.at(s.projects, index, (p) => (p.path = value.trim())))),
        )
        .addExtraButton((button) =>
          button
            .setIcon("trash-2")
            .setTooltip("Remove this link")
            .onClick(() => this.change((s) => s.projects.splice(index, 1))),
        );
      this.approval(el, projectSignature(link), `The link for “${link.folder}”`);
    });

    this.addRow(
      el,
      "Add a link by hand",
      "Adds an empty row above. It is usually easier to press “Link a project folder” in a folder’s “!” menu, " +
        "which lets you choose the folder instead of typing its path.",
      "Add a link",
      () => this.change((s) => s.projects.push({ folder: "", path: "" }), ".audience-project-row"),
    );
  }

  // --- Who each note is for -------------------------------------------------

  private audienceSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Who each note is for",
      "Sorts notes into For me, For AI and Unsorted in the Audience tab.",
      "audience",
    );

    this.help(
      new Setting(el)
        .setName("Property name")
        .setDesc("The property at the top of a note that says who it is for. Its values are human, ai and both.")
        .addText((text) =>
          text
            .setPlaceholder(DEFAULT_PROPERTY)
            .setValue(settings.property)
            .onChange((value) => this.plugin.update((s) => (s.property = value.trim() || DEFAULT_PROPERTY))),
        ),
      "property",
    );

    this.help(
      new Setting(el)
        .setName("Folder rules")
        .setDesc(
          "Marks every file in a folder at once. In each row: the folder, whether the rule is for that one folder " +
            "or any folder with that name, and who its files are for.",
        ),
      "rules",
    );

    settings.rules.forEach((rule, index) => {
      new Setting(el)
        .setClass("audience-list-row")
        .setClass("audience-rule-row")
        .addText((text) =>
          text
            .setPlaceholder(rule.scope === "path" ? "Folder/Subfolder" : "folder-name")
            .setValue(rule.folder)
            .onChange((value) => this.plugin.update((s) => this.at(s.rules, index, (r) => (r.folder = value)))),
        )
        .addDropdown((dropdown) =>
          dropdown
            .addOption("path", "This exact folder")
            .addOption("name", "Any folder with this name")
            .setValue(rule.scope)
            .onChange((value) =>
              this.plugin.update((s) => this.at(s.rules, index, (r) => (r.scope = value === "name" ? "name" : "path"))),
            ),
        )
        .addDropdown((dropdown) => {
          for (const audience of AUDIENCES) dropdown.addOption(audience, AUDIENCE_LABEL[audience]);
          dropdown
            .setValue(rule.audience)
            .onChange((value) => this.plugin.update((s) => this.at(s.rules, index, (r) => (r.audience = value as Audience))));
        })
        .addExtraButton((button) =>
          button
            .setIcon("trash-2")
            .setTooltip("Remove this rule")
            .onClick(() => this.change((s) => s.rules.splice(index, 1))),
        );
    });

    this.addRow(
      el,
      "Add a folder rule",
      "Adds an empty row above. Type a folder and choose who its files are for.",
      "Add a rule",
      () => this.change((s) => s.rules.push({ folder: "", scope: "path", audience: "ai" }), ".audience-rule-row"),
    );
  }

  // --- Advanced -------------------------------------------------------------

  private advancedSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    const pending =
      !this.plugin.isApproved(environmentSignature(settings)) || !this.plugin.isApproved(walkthroughSignature(settings));

    const details = el.createEl("details", { cls: "audience-advanced" });
    // Something waiting for approval must not be hidden behind a closed section.
    details.open = this.advancedOpen || pending;
    details.addEventListener("toggle", () => (this.advancedOpen = details.open));
    details.createEl("summary", {
      cls: "audience-advanced-summary",
      text: pending ? "Advanced (something here needs your approval)" : "Advanced: terminal app and worktrees",
    });
    details.createEl("p", {
      cls: "audience-hint",
      text:
        "Most people never need to change anything here. These settings choose a different terminal app, say where " +
        "worktrees (separate working copies of a git project) are put, and choose the AI tool for the walkthrough.",
    });

    const terminal = this.help(
      new Setting(details)
        .setName("Terminal app")
        .setDesc(
          "Leave empty to use your computer’s own terminal app. To use another, write the command that opens it, " +
            "with {{script}} where the file to run goes.",
        )
        .setClass("audience-wide")
        .addText((text) =>
          text
            .setPlaceholder("Automatic")
            .setValue(settings.terminal)
            .onChange((value) => this.plugin.update((s) => (s.terminal = value.trim()))),
        ),
      "terminal",
    );
    const platform = Platform.isMacOS ? "darwin" : "linux";
    const automatic = createDiv({ cls: "audience-example" });
    automatic.appendText("When this is empty, the plugin uses: ");
    automatic.createEl("code", { text: defaultTerminal(platform) });
    terminal.settingEl.insertAdjacentElement("afterend", automatic);
    automatic.insertAdjacentElement("afterend", this.terminalPicker(platform));

    const fallback = defaultSettings().worktreePath;
    const sampleProject = settings.projects[0]?.path || "~/Projects/my-app";
    const example = createDiv({ cls: "audience-example" });
    const showExample = (): void => {
      const path = fillTemplate(
        this.plugin.settings.worktreePath,
        { project: sampleProject, projectName: sampleProject.split("/").pop() ?? "", branch: "ai/fix-typo" },
        false,
      );
      example.empty();
      example.appendText(`For example, for the project ${sampleProject} and a branch you name ai/fix-typo, the new copy goes in: `);
      example.createEl("code", { text: path });
    };

    const worktree = this.help(
      new Setting(details)
        .setName("Where new worktrees go")
        .setDesc(
          "Only used by buttons set to run “in a new worktree”. It is a recipe for the folder name: the words in " +
            "double curly brackets are swapped for the project and the branch name each time.",
        )
        .setClass("audience-wide")
        .addText((text) =>
          text
            .setPlaceholder(fallback)
            .setValue(settings.worktreePath)
            .onChange((value) => {
              void this.plugin.update((s) => (s.worktreePath = value.trim() || fallback));
              showExample();
            }),
        ),
      "worktreePath",
    );
    worktree.settingEl.insertAdjacentElement("afterend", example);
    showExample();
    this.approval(details, environmentSignature(settings), "The terminal or worktree setting");

    this.help(
      new Setting(details)
        .setName("Walkthrough command")
        .setDesc("The command behind “Walk me through my setup”. {{prompt}} is swapped for the request sent to the AI.")
        .setClass("audience-wide")
        .addText((text) =>
          text
            .setPlaceholder("claude {{prompt}}")
            .setValue(settings.walkthrough)
            .onChange((value) => this.plugin.update((s) => (s.walkthrough = value.trim() || "claude {{prompt}}"))),
        ),
      "walkthroughCommand",
    );
    this.approval(details, walkthroughSignature(settings), "The walkthrough command");
  }

  // --- Helpers --------------------------------------------------------------

  /** Edits one item of a list, if it is still there. */
  private at<T>(list: T[], index: number, edit: (item: T) => void): void {
    const item = list[index];
    if (item !== undefined) edit(item);
  }

  /**
   * One button per terminal app found on this computer. A click fills in the command that opens it,
   * which counts as a change made in the settings screen, so it is approved like typing it would be.
   */
  private terminalPicker(platform: string): HTMLElement {
    const box = createDiv({ cls: "audience-terminal-picker" });
    const { installed, missing } = this.plugin.launcher.terminalPresets();
    if (installed.length === 0 && missing.length === 0) return box;

    const current = matchPreset(this.plugin.settings.terminal, platform);
    const row = box.createDiv({ cls: "audience-actions" });
    row.createSpan({ cls: "audience-actions-label", text: installed.length ? "Use this app:" : "No known terminal app found." });
    for (const preset of installed) {
      const active = current?.name === preset.name;
      const button = row.createEl("button", {
        text: active ? `${preset.name} (in use)` : preset.name,
        attr: { "aria-pressed": String(active), "aria-label": `Open AI tools in ${preset.name}: ${preset.template}` },
      });
      button.toggleClass("mod-cta", active);
      button.addEventListener("click", () => {
        if (active) return;
        // The platform's own default is stored as empty, so it keeps meaning “automatic”.
        const value = preset.template === defaultTerminal(platform) ? "" : preset.template;
        void this.plugin.update((s) => (s.terminal = value)).then(() => this.display());
      });
    }
    if (missing.length > 0) {
      box.createDiv({
        cls: "audience-example",
        text: `Also works, once installed: ${missing.map((preset) => preset.name).join(", ")}.`,
      });
    }
    return box;
  }

  /**
   * For changes that add or remove a row: apply, then redraw this screen.
   * With a selector, the last matching row is scrolled into view and its first field focused,
   * so it is obvious what the “Add” button just did.
   */
  private change(mutate: Parameters<AudiencePlugin["update"]>[0], focus?: string): void {
    void this.plugin.update(mutate).then(() => {
      this.display();
      if (!focus) return;
      const added = Array.from(this.containerEl.querySelectorAll<HTMLElement>(focus)).pop();
      if (!added) return;
      added.scrollIntoView({ block: "center" });
      added.addClass("audience-just-added");
      added.querySelector<HTMLElement>("input, textarea")?.focus();
    });
  }
}

/** The line under a switch: what the kind is, and how the ignore list currently affects it. */
function describeKind(kind: Kind, { state, ignored }: KindState): string {
  if (state === "off") return `${KIND_HELP[kind]} Off: its file endings are in “Names to ignore” below.`;
  if (state === "partial") return `${KIND_HELP[kind]} On, except ${ignored.join(", ")}, listed in “Names to ignore” below.`;
  return KIND_HELP[kind];
}

function renderHelp(panel: HTMLElement, topic: HelpTopic): void {
  for (const block of topic.body as readonly HelpBlock[]) {
    if (typeof block === "string") {
      if (block) panel.createEl("p", { text: block });
    } else if ("example" in block) {
      panel.createEl("pre", { cls: "audience-help-example" }).createEl("code", { text: block.example });
    } else {
      const list = panel.createEl("dl", { cls: "audience-help-terms" });
      for (const [term, meaning] of block.terms) {
        // Things to type are shown as code. Names of options are shown as ordinary bold words.
        if (/^[{*]|_/.test(term)) list.createEl("dt").createEl("code", { text: term });
        else list.createEl("dt", { text: term });
        list.createEl("dd", { text: meaning });
      }
    }
  }
}
