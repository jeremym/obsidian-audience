import { PluginSettingTab, Setting, type App } from "obsidian";
import { AUDIENCES, type Audience } from "./audience.ts";
import {
  DEFAULT_CONFIG_PATH,
  DEFAULT_PROPERTY,
  WHERES,
  WHERE_LABEL,
  commandSignature,
  environmentSignature,
  projectSignature,
  walkthroughSignature,
  type Where,
} from "./config.ts";
import { FLAGGABLE_KINDS, KIND_LABEL } from "./files.ts";
import { AUDIENCE_LABEL } from "./labels";
import type AudiencePlugin from "./main";

const VARIABLES_HELP =
  "You can use {{folder}} (the vault folder), {{project}} (the linked project folder), {{vault}} (the whole vault) " +
  "and {{file}} (the file you clicked, if any). Each is filled in and quoted safely for you.";

export class AudienceSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: AudiencePlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("audience-settings");

    this.configNoteSection(containerEl);
    this.audienceSection(containerEl);
    this.flagSection(containerEl);
    this.projectSection(containerEl);
    this.commandSection(containerEl);
    this.terminalSection(containerEl);
  }

  private heading(el: HTMLElement, name: string, description: string): void {
    new Setting(el).setName(name).setDesc(description).setHeading();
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

  private configNoteSection(el: HTMLElement): void {
    this.heading(
      el,
      "Config note",
      "Every setting below is also kept in one note in your vault, written so that an AI can read it and explain " +
        "your setup to you. Editing that note changes these settings, and the other way round.",
    );

    new Setting(el)
      .setName("Where the config note lives")
      .setDesc("The note’s path inside the vault. If you change this, the note is created at the new path.")
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_CONFIG_PATH)
          .setValue(this.plugin.configPath)
          .onChange((value) => this.plugin.setConfigPath(value.trim() || DEFAULT_CONFIG_PATH)),
      )
      .addButton((button) => button.setButtonText("Open the note").onClick(() => void this.plugin.openConfigNote()));

    new Setting(el)
      .setName("Walk me through my setup")
      .setDesc("Starts an AI in your vault and asks it to read the config note and explain what is set up.")
      .addButton((button) =>
        button
          .setButtonText("Start the walkthrough")
          .setCta()
          .onClick(() => void this.plugin.walkthrough()),
      );
  }

  private audienceSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(el, "Who each note is for", "How notes are sorted into For me, For AI and Unsorted.");

    new Setting(el)
      .setName("Property name")
      .setDesc(
        "The property at the top of a note that says who it is for. Its values are human, ai and both. " +
          "Leave this as “audience” unless your vault already uses that name for something else.",
      )
      .addText((text) =>
        text
          .setPlaceholder(DEFAULT_PROPERTY)
          .setValue(settings.property)
          .onChange((value) => this.plugin.update((s) => (s.property = value.trim() || DEFAULT_PROPERTY))),
      );

    new Setting(el)
      .setName("Folder rules")
      .setDesc(
        "A folder rule sets the audience for every file in a folder that does not say otherwise. " +
          "A note’s own property always wins, and the rule on the closest folder beats one higher up.",
      );

    settings.rules.forEach((rule, index) => {
      new Setting(el)
        .setClass("audience-list-row")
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

    new Setting(el).addButton((button) =>
      button
        .setButtonText("Add folder rule")
        .onClick(() => this.change((s) => s.rules.push({ folder: "", scope: "path", audience: "ai" }))),
    );
  }

  private flagSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Files to flag",
      "Folders get a “!” badge when they hold files Obsidian leaves out of its file list, such as scripts. " +
        "Those are always flagged. You can also flag kinds of file that Obsidian does show.",
    );

    for (const kind of FLAGGABLE_KINDS) {
      new Setting(el)
        .setName(`Also flag ${KIND_LABEL[kind].many}`)
        .setDesc(FLAG_HELP[kind] ?? "")
        .addToggle((toggle) =>
          toggle.setValue(settings.alsoFlag.includes(kind)).onChange((on) =>
            this.plugin.update((s) => {
              s.alsoFlag = s.alsoFlag.filter((item) => item !== kind);
              if (on) s.alsoFlag.push(kind);
            }),
          ),
        );
    }

    new Setting(el)
      .setName("Names to ignore")
      .setDesc(
        "One per line. A file or folder with one of these names is skipped completely. " +
          "Write *.ext to skip every file with that extension, for example *.pyc.",
      )
      .addTextArea((area) => {
        area.inputEl.rows = 6;
        area.setValue(settings.ignore.join("\n")).onChange((value) =>
          this.plugin.update((s) => {
            s.ignore = value
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean);
          }),
        );
      });

    new Setting(el)
      .setName("Folder markers")
      .setDesc(
        "A marker puts a label on any folder that contains all of the listed files. " +
          "Use it to spot folders set up a particular way, whatever format they follow. List file names separated by commas.",
      );

    settings.markers.forEach((marker, index) => {
      new Setting(el)
        .setClass("audience-list-row")
        .addText((text) =>
          text
            .setPlaceholder("Label")
            .setValue(marker.label)
            .onChange((value) => this.plugin.update((s) => this.at(s.markers, index, (m) => (m.label = value)))),
        )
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
        )
        .addExtraButton((button) =>
          button
            .setIcon("trash-2")
            .setTooltip("Remove this marker")
            .onClick(() => this.change((s) => s.markers.splice(index, 1))),
        );
    });

    new Setting(el).addButton((button) =>
      button.setButtonText("Add marker").onClick(() => this.change((s) => s.markers.push({ label: "", files: [] }))),
    );
  }

  private projectSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Linked projects",
      "A link says which folder on your disk holds the real code for a vault folder. " +
        "“Start an AI in the project” opens there. A link covers every folder inside the vault folder too. " +
        "The easiest way to add one is the “Link a project folder” button in the Audience tab.",
    );

    new Setting(el)
      .setName("Where your projects usually live")
      .setDesc(
        "Optional. If you set this, linking a vault folder guesses a matching folder inside it. " +
          "For example, with ~/Projects, the vault folder “My App” guesses ~/Projects/my-app.",
      )
      .addText((text) =>
        text
          .setPlaceholder("~/Projects")
          .setValue(settings.projectsRoot)
          .onChange((value) => this.plugin.update((s) => (s.projectsRoot = value.trim()))),
      );

    settings.projects.forEach((link, index) => {
      new Setting(el)
        .setClass("audience-list-row")
        .addText((text) =>
          text
            .setPlaceholder("Vault folder")
            .setValue(link.folder)
            .onChange((value) => this.plugin.update((s) => this.at(s.projects, index, (p) => (p.folder = value.trim())))),
        )
        .addText((text) =>
          text
            .setPlaceholder("~/Projects/my-project")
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

    new Setting(el).addButton((button) =>
      button.setButtonText("Add link").onClick(() => this.change((s) => s.projects.push({ folder: "", path: "" }))),
    );
  }

  private commandSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(
      el,
      "Commands",
      "Each command becomes a “Start an AI” button on every folder. " +
        "It opens a terminal window in the right place and runs the command line you give it.",
    );

    settings.commands.forEach((command, index) => {
      const box = el.createDiv({ cls: "audience-command" });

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
            .setTooltip("Remove this command")
            .onClick(() => this.change((s) => s.commands.splice(index, 1))),
        );

      new Setting(box)
        .setName("Where it runs")
        .setDesc(
          "The vault folder is the folder of notes you clicked. The linked project folder is the real code on disk. " +
            "A new worktree is a separate working copy of that project on its own branch, so the AI’s changes stay apart until you merge them.",
        )
        .addDropdown((dropdown) => {
          for (const where of WHERES) dropdown.addOption(where, WHERE_LABEL[where]);
          dropdown
            .setValue(command.where)
            .onChange((value) => this.plugin.update((s) => this.at(s.commands, index, (c) => (c.where = value as Where))));
        });

      new Setting(box)
        .setName("Command line")
        .setDesc(`Exactly what is typed into the terminal, for example “claude” or “codex”. ${VARIABLES_HELP}`)
        .setClass("audience-wide")
        .addText((text) =>
          text
            .setPlaceholder("claude")
            .setValue(command.run)
            .onChange((value) => this.plugin.update((s) => this.at(s.commands, index, (c) => (c.run = value)))),
        );

      new Setting(box)
        .setName("Help text")
        .setDesc("A plain explanation of what this button does. It is shown when you hover over the button, and in the config note.")
        .setClass("audience-wide")
        .addTextArea((area) => {
          area.inputEl.rows = 3;
          area
            .setValue(command.help)
            .onChange((value) => this.plugin.update((s) => this.at(s.commands, index, (c) => (c.help = value))));
        });

      this.approval(box, commandSignature(command), `The command “${command.name}”`);
    });

    new Setting(el).addButton((button) =>
      button
        .setButtonText("Add command")
        .onClick(() => this.change((s) => s.commands.push({ name: "", run: "", where: "vault", help: "" }))),
    );
  }

  private terminalSection(el: HTMLElement): void {
    const { settings } = this.plugin;
    this.heading(el, "Terminal and worktrees", "How a terminal window is opened, and where new worktrees are put.");

    new Setting(el)
      .setName("Terminal")
      .setDesc(
        "Leave empty to use your system’s normal terminal app. To use another, give the command that opens it, " +
          "with {{script}} where the file to run goes. For example: open -a iTerm {{script}}",
      )
      .setClass("audience-wide")
      .addText((text) =>
        text
          .setPlaceholder("Automatic")
          .setValue(settings.terminal)
          .onChange((value) => this.plugin.update((s) => (s.terminal = value.trim()))),
      );

    new Setting(el)
      .setName("Worktree location")
      .setDesc(
        "Where a new worktree is created. {{project}} is the project folder, {{projectName}} is its name, and " +
          "{{branch}} is the branch name you type when starting. The default puts worktrees beside the project.",
      )
      .setClass("audience-wide")
      .addText((text) =>
        text
          .setPlaceholder("{{project}}.worktrees/{{branch}}")
          .setValue(settings.worktreePath)
          .onChange((value) =>
            this.plugin.update((s) => (s.worktreePath = value.trim() || "{{project}}.worktrees/{{branch}}")),
          ),
      );
    this.approval(el, environmentSignature(settings), "The terminal or worktree setting");

    new Setting(el)
      .setName("Walkthrough command")
      .setDesc("The command behind “Walk me through my setup”. {{prompt}} is the request sent to the AI.")
      .setClass("audience-wide")
      .addText((text) =>
        text
          .setPlaceholder("claude {{prompt}}")
          .setValue(settings.walkthrough)
          .onChange((value) => this.plugin.update((s) => (s.walkthrough = value.trim() || "claude {{prompt}}"))),
      );
    this.approval(el, walkthroughSignature(settings), "The walkthrough command");
  }

  /** Edits one item of a list, if it is still there. */
  private at<T>(list: T[], index: number, edit: (item: T) => void): void {
    const item = list[index];
    if (item !== undefined) edit(item);
  }

  /** For changes that add or remove a row: apply, then redraw this screen. */
  private change(mutate: Parameters<AudiencePlugin["update"]>[0]): void {
    void this.plugin.update(mutate).then(() => this.display());
  }
}

const FLAG_HELP: Partial<Record<(typeof FLAGGABLE_KINDS)[number], string>> = {
  script: "Code such as .py, .sh and .js. Obsidian hides these anyway, so this only matters if another plugin shows them.",
  data: "Structured files such as .json, .csv and .yaml.",
  database: "Database files such as .db and .sqlite.",
  document: "PDFs, Word, Excel and similar. Obsidian shows PDFs in its file list, but they are easy to miss among notes.",
  archive: "Compressed files such as .zip.",
  media: "Images, audio and video. Usually left off, because notes often have many attachments.",
};
