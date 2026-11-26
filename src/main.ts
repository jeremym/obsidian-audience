import { Menu, Notice, Plugin, TFile, TFolder, debounce, normalizePath, type MenuItem, type TAbstractFile } from "obsidian";
import { AUDIENCES, resolveAudience, type Audience, type FolderRule, type Resolution } from "./audience.ts";
import { badgeBackground, cssVariableName, parseRgb, readableOn, toHex } from "./color.ts";
import {
  DEFAULT_CONFIG_PATH,
  allSignatures,
  checkConfigPath,
  defaultSettings,
  findProject,
  projectSignature,
  sanitizeSettings,
  type AudienceSettings,
} from "./config.ts";
import { ConfigNote } from "./confignote";
import { ExplorerBadges } from "./explorer";
import { PREVIEW_LIMIT_BYTES, describeKinds, isTextLike, parentOf, type ExtraFile } from "./files.ts";
import { FILE_VIEW_TYPE, FilePreviewView } from "./fileview";
import { AUDIENCE_LABEL } from "./labels";
import { Launcher, fileManagerLabel } from "./launcher";
import { askText } from "./modals";
import { Scanner } from "./scanner";
import { AudienceSettingTab } from "./settings";
import { AudienceView, VIEW_TYPE } from "./view";

/** What is kept in the plugin's own data file, outside the vault's notes. */
interface StoredData {
  configPath?: string;
  /** Signatures of the commands, links and terminal settings the user has approved. */
  approved?: string[];
  /** A copy of the settings, used until the config note has been read. */
  settings?: unknown;
}

const BADGE_VARIABLES = ["--audience-flag-bg", "--audience-flag-fg", "--audience-flag-text"];

/** How many hidden files a folder's menu lists before pointing to the tab. */
const MENU_FILE_LIMIT = 10;

export default class AudiencePlugin extends Plugin {
  settings: AudienceSettings = defaultSettings();
  configPath = DEFAULT_CONFIG_PATH;
  private approved = new Set<string>();

  readonly scanner = new Scanner(
    this.app,
    () => this.settings,
    () => this.refresh(),
  );
  readonly launcher = new Launcher(this);
  private readonly configNote = new ConfigNote(this);
  private readonly badges = new ExplorerBadges(this);
  private statusBar: HTMLElement | null = null;

  /** Redraws everything the plugin shows. Cheap, so it is called freely. */
  private readonly refresh = debounce(
    () => {
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
        if (leaf.view instanceof AudienceView) leaf.view.render();
      }
      for (const leaf of this.app.workspace.getLeavesOfType(FILE_VIEW_TYPE)) {
        if (leaf.view instanceof FilePreviewView) leaf.view.refresh();
      }
      this.badges.refresh();
      this.updateStatusBar();
      this.applyBadgeColor();
    },
    200,
    true,
  );

  /** Saves settings, rewrites the config note and looks at the disk again, once typing has paused. */
  private readonly persist = debounce(
    () => {
      void (async () => {
        // Drop approvals for things that no longer exist, such as half-typed commands.
        const current = new Set(allSignatures(this.settings));
        this.approved = new Set([...this.approved].filter((signature) => current.has(signature)));
        await this.saveStored();
        await this.configNote.write();
        await this.scanner.scan();
      })();
    },
    600,
    true,
  );

  private readonly rescanSoon = debounce(() => void this.scanner.scan(), 500, true);
  private readonly readConfigSoon = debounce((file: TFile) => void this.configNote.onModify(file), 1500, true);

  async onload(): Promise<void> {
    await this.loadStored();

    this.registerView(VIEW_TYPE, (leaf) => new AudienceView(leaf, this));
    this.registerView(FILE_VIEW_TYPE, (leaf) => new FilePreviewView(leaf, this));
    this.addSettingTab(new AudienceSettingTab(this.app, this));
    this.addRibbonIcon("users", "Open Audience", () => void this.openView());

    this.statusBar = this.addStatusBarItem();
    this.statusBar.addClass("audience-status", "mod-clickable");
    this.statusBar.addEventListener("click", () => void this.openView(""));

    this.addCommand({ id: "open", name: "Open the tab", callback: () => void this.openView() });
    this.addCommand({ id: "rescan", name: "Look again for scripts and hidden files", callback: () => void this.rescan() });
    this.addCommand({ id: "open-config", name: "Open the config note", callback: () => void this.openConfigNote() });
    this.addCommand({ id: "walkthrough", name: "Walk me through my setup", callback: () => void this.walkthrough() });
    this.addCommand({
      id: "folder-actions",
      name: "Show actions for this note’s folder",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) this.showFolderMenu(parentOf(file.path));
        return true;
      },
    });
    for (const audience of AUDIENCES) {
      this.addNoteCommand(`mark-${audience}`, `Mark this note: ${AUDIENCE_LABEL[audience]}`, audience);
    }
    this.addNoteCommand("clear", "Remove the audience mark from this note", null);

    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => this.addToFileMenu(menu, file)));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.badges.refresh()));
    // The badge's text colour depends on the theme, so work it out again when the theme changes.
    this.registerEvent(this.app.workspace.on("css-change", () => this.applyBadgeColor()));
    this.applyBadgeColor();
    this.registerEvent(this.app.metadataCache.on("changed", this.refresh));
    this.registerEvent(this.app.metadataCache.on("resolved", this.refresh));

    this.app.workspace.onLayoutReady(async () => {
      // Registered here because Obsidian reports every existing file as "created" while it starts up.
      this.registerEvent(this.app.vault.on("create", () => this.rescanSoon()));
      this.registerEvent(this.app.vault.on("delete", (file) => void this.onDelete(file)));
      this.registerEvent(this.app.vault.on("rename", (file, oldPath) => void this.onRename(file, oldPath)));
      this.registerEvent(
        this.app.vault.on("modify", (file) => {
          if (file instanceof TFile && file.path === this.configNote.path) this.readConfigSoon(file);
        }),
      );
      await this.configNote.load();
      await this.scanner.scan();
    });
  }

  onunload(): void {
    this.badges.detach();
    for (const body of this.windowBodies()) {
      for (const name of BADGE_VARIABLES) body.style.removeProperty(name);
    }
  }

  // --- Badge colour ---------------------------------------------------------

  /**
   * Hands the chosen colour to the stylesheet, with text that stays readable on top of it.
   * Obsidian can show panes, and its settings, in separate windows, so every window gets it.
   * Pass an element to cover one that is not part of the workspace, such as the settings screen.
   */
  applyBadgeColor(extra?: HTMLElement): void {
    const color = this.settings.badgeColor;
    const background = badgeBackground(color);
    let text = "var(--text-normal)";
    if (color === "accent") text = "var(--text-on-accent)";
    else if (color !== "subtle") text = readableOn(this.resolveColor(background));

    const targets = this.windowBodies();
    if (extra) targets.add(extra.ownerDocument.body);
    for (const { style } of targets) {
      style.setProperty("--audience-flag-bg", background);
      style.setProperty("--audience-flag-fg", text);
      // Where the colour is used for text, such as the count in the status bar.
      style.setProperty("--audience-flag-text", color === "subtle" ? "var(--text-muted)" : background);
    }
  }

  /** The page body of the main window and of every window a pane has been moved into. */
  private windowBodies(): Set<HTMLElement> {
    const bodies = new Set<HTMLElement>([activeDocument.body]);
    this.app.workspace.iterateAllLeaves((leaf) => bodies.add(leaf.view.containerEl.ownerDocument.body));
    return bodies;
  }

  /** The badge colour as "#rrggbb", whatever it was chosen as. Used to set up the colour picker. */
  badgeHex(): string {
    return toHex(this.resolveColor(badgeBackground(this.settings.badgeColor)));
  }

  /** Asks the browser what a CSS colour, such as a theme variable, comes out as. */
  private resolveColor(css: string): [number, number, number] {
    const fallback: [number, number, number] = [233, 151, 63];
    // A theme variable is looked up on the page; the value is then turned into plain red, green and blue by a canvas,
    // which understands every colour format (hex, rgb, hsl). Nothing is added to the page.
    const name = cssVariableName(css);
    const value = name ? getComputedStyle(activeDocument.body).getPropertyValue(name).trim() : css;
    const context = activeDocument.createElement("canvas").getContext("2d");
    if (!value || !context) return fallback;
    const sentinel = "#010203";
    context.fillStyle = sentinel;
    context.fillStyle = value;
    const result = String(context.fillStyle);
    if (result === sentinel && value.toLowerCase() !== sentinel) return fallback;
    return parseRgb(result) ?? fallback;
  }

  // --- Audience -------------------------------------------------------------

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
    await this.update((settings) => {
      settings.rules = settings.rules.filter((rule) => !(rule.scope === "path" && rule.folder === folder));
      if (audience !== null) settings.rules.push({ folder, scope: "path", audience });
    });
  }

  // --- Settings and approval ------------------------------------------------

  /**
   * A change made by the user inside Obsidian. Whatever this change adds is approved,
   * because the user made it. Anything that was already waiting for approval stays waiting.
   */
  async update(mutate: (settings: AudienceSettings) => void): Promise<void> {
    const before = new Set(allSignatures(this.settings));
    mutate(this.settings);
    for (const signature of allSignatures(this.settings)) {
      if (!before.has(signature)) this.approved.add(signature);
    }
    this.refresh();
    this.persist();
  }

  /** A change read from the config note. It takes effect, but approves nothing. */
  async applyFromNote(settings: AudienceSettings): Promise<void> {
    this.settings = settings;
    await this.saveStored();
    await this.scanner.scan();
  }

  isApproved(signature: string): boolean {
    return this.approved.has(signature);
  }

  async approve(signatures: string[]): Promise<void> {
    for (const signature of signatures) this.approved.add(signature);
    await this.saveStored();
    this.refresh();
  }

  /**
   * Asks where the config note should live, saying what will happen before anything is changed.
   * Resolves true if the note was moved.
   */
  async promptMoveConfigNote(): Promise<boolean> {
    const { vault } = this.app;
    const current = this.configNote.path;
    const taken = (path: string): boolean => {
      const wanted = path.toLowerCase();
      return vault.getAllLoadedFiles().some((file) => file.path.toLowerCase() === wanted);
    };

    const answer = await askText(this.app, {
      title: "Move the config note",
      description:
        `The note is at “${current}” now. Type where it should live instead, for example “Settings/Audience config”. ` +
        "Nothing changes until you press the button.",
      value: current.replace(/\.md$/i, ""),
      placeholder: DEFAULT_CONFIG_PATH.replace(/\.md$/i, ""),
      confirmText: "Create it and move my settings",
      check: (value) => {
        const result = checkConfigPath(value, vault.configDir);
        if ("error" in result) return { message: result.error, blocked: true };
        if (result.path.toLowerCase() === current.toLowerCase()) {
          return { message: "The note is already there. Type a different place, or press Cancel.", blocked: true };
        }
        if (taken(result.path)) {
          return { message: `Something is already saved at “${result.path}”. Choose a different name.`, blocked: true };
        }
        const folder = parentOf(result.path);
        const newFolder = folder !== "" && !taken(folder) ? ` The folder “${folder}” does not exist yet either, so it will be created too.` : "";
        return {
          message:
            `“${result.path}” does not exist yet. It will be created now and your settings moved into it. ` +
            `The old note at “${current}” will be removed.${newFolder}`,
          blocked: false,
        };
      },
    });
    if (!answer) return false;

    const result = checkConfigPath(answer.value, vault.configDir);
    if ("error" in result || taken(result.path)) return false;
    try {
      await this.moveConfigNote(result.path);
      new Notice(`The config note now lives at “${result.path}”.`);
      return true;
    } catch (error) {
      console.error("Audience: could not move the config note", error);
      new Notice(`Audience could not move its config note to “${result.path}”. It is still at “${this.configNote.path}”.`);
      return false;
    }
  }

  private async moveConfigNote(path: string): Promise<void> {
    const { vault, fileManager } = this.app;
    // Make sure the note holds the latest settings before it moves.
    await this.configNote.write();
    const folder = parentOf(path);
    if (folder !== "" && !vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);

    const old = vault.getAbstractFileByPath(this.configNote.path);
    // Moving, rather than copying and deleting, keeps any links to the note working.
    if (old instanceof TFile) await fileManager.renameFile(old, path);
    this.configPath = normalizePath(path);
    await this.saveStored();
    await this.configNote.write();
  }

  private async loadStored(): Promise<void> {
    const stored = ((await this.loadData()) ?? {}) as StoredData & Record<string, unknown>;
    // Version 0.1 stored the settings at the top level.
    this.settings = sanitizeSettings(stored.settings ?? stored);
    this.configPath = typeof stored.configPath === "string" ? stored.configPath : DEFAULT_CONFIG_PATH;
    // On first run there is nothing to distrust: the settings are the plugin's own defaults.
    this.approved = new Set(Array.isArray(stored.approved) ? stored.approved : allSignatures(this.settings));
  }

  private async saveStored(): Promise<void> {
    const stored: StoredData = { configPath: this.configPath, approved: [...this.approved], settings: this.settings };
    await this.saveData(stored);
  }

  // --- Opening things -------------------------------------------------------

  /** Opens the Audience tab. With a folder, it shows that folder's scripts and files. */
  async openView(folder?: string): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf = existing ?? workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
    if (folder !== undefined && leaf.view instanceof AudienceView) leaf.view.focusFolder(folder);
  }

  /** Text files open in a read-only preview inside Obsidian. Everything else opens in its own app. */
  async openExtra(file: Pick<ExtraFile, "path" | "name" | "size">): Promise<void> {
    if (isTextLike(file.name) && file.size <= PREVIEW_LIMIT_BYTES) {
      const leaf = this.app.workspace.getLeaf("tab");
      await leaf.setViewState({ type: FILE_VIEW_TYPE, state: { path: file.path }, active: true });
      await this.app.workspace.revealLeaf(leaf);
    } else {
      this.launcher.openInDefaultApp(file.path);
    }
  }

  async openConfigNote(): Promise<void> {
    await this.configNote.write();
    const file = this.app.vault.getAbstractFileByPath(this.configNote.path);
    if (file instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(file);
  }

  async walkthrough(): Promise<void> {
    await this.configNote.write();
    await this.launcher.run(
      { name: "Walk me through my setup", run: this.settings.walkthrough, where: "vault", help: "" },
      {
        folder: "",
        prompt:
          `Read the note "${this.configNote.path}" in this folder. It is the configuration for the Audience plugin ` +
          "for Obsidian, and it is written for you. Follow the instructions in it: walk me through what is set up, " +
          "then ask what I would like to change.",
      },
    );
  }

  async rescan(): Promise<void> {
    await this.scanner.scan();
  }

  // --- Menus ----------------------------------------------------------------

  /** The menu behind a folder's “!” badge: its hidden files, then the ways to start an AI there. */
  showFolderMenu(folder: string, event?: MouseEvent): void {
    const menu = new Menu();
    this.addFolderItems(menu, folder);
    if (event) menu.showAtMouseEvent(event);
    else menu.showAtPosition({ x: window.innerWidth / 2, y: window.innerHeight / 3 });
  }

  private addFolderItems(menu: Menu, folder: string): void {
    const files = this.scanner.filesUnder(folder);
    const summary = this.scanner.summaries.get(folder);

    if (summary && files.length > 0) {
      menu.addItem((item) => item.setTitle(`Here: ${describeKinds(summary.byKind)}`).setIsLabel(true));
      const prefix = folder === "" ? "" : `${folder}/`;
      for (const file of files.slice(0, MENU_FILE_LIMIT)) {
        menu.addItem((item) =>
          item
            .setTitle(file.path.slice(prefix.length))
            .setIcon("file")
            .onClick(() => void this.openExtra(file)),
        );
      }
      menu.addItem((item) =>
        item
          .setTitle(files.length > MENU_FILE_LIMIT ? `Show all ${files.length} in the Audience tab` : "Show in the Audience tab")
          .setIcon("users")
          .onClick(() => void this.openView(folder)),
      );
      menu.addSeparator();
    }

    if (this.launcher.unavailableReason() !== null) return;
    const worktrees = this.launcher.canMakeWorktree(folder);
    for (const command of this.settings.commands) {
      if (!command.name.trim()) continue;
      if (command.where === "worktree" && !worktrees) continue;
      menu.addItem((item) =>
        item
          .setTitle(command.name)
          .setIcon("terminal")
          .onClick(() => void this.launcher.run(command, { folder })),
      );
    }
    if (folder !== "") {
      const link = findProject(folder, this.settings.projects);
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle(link ? `Project: ${link.path} (change)` : "Link a project folder")
          .setIcon("link")
          .onClick(() => void this.launcher.linkProject(folder)),
      );
      menu.addItem((item) =>
        item
          .setTitle(fileManagerLabel())
          .setIcon("folder-open")
          .onClick(() => this.launcher.showInFileManager(folder)),
      );
    }
  }

  /** Adds an “Audience” entry to the right-click menu of a note or folder. */
  private addToFileMenu(menu: Menu, file: TAbstractFile): void {
    const isNote = file instanceof TFile && file.extension === "md";
    const isFolder = file instanceof TFolder && !file.isRoot();
    if (!isNote && !isFolder) return;

    menu.addItem((item) => {
      item.setSection("audience").setTitle("Audience").setIcon("users");
      // Submenus are not part of Obsidian's public API. Without them, fall back to a separate menu.
      const withSubmenu = item as MenuItem & { setSubmenu?: () => Menu };
      if (typeof withSubmenu.setSubmenu === "function") {
        this.fillFileMenu(withSubmenu.setSubmenu(), file);
      } else {
        item.onClick((event) => {
          const fallback = new Menu();
          this.fillFileMenu(fallback, file);
          if (event instanceof MouseEvent) fallback.showAtMouseEvent(event);
          else fallback.showAtPosition({ x: window.innerWidth / 2, y: window.innerHeight / 3 });
        });
      }
    });
  }

  private fillFileMenu(menu: Menu, file: TAbstractFile): void {
    if (file instanceof TFile) {
      const current = this.resolve(file);
      for (const audience of AUDIENCES) {
        menu.addItem((item) =>
          item
            .setTitle(`Mark as: ${AUDIENCE_LABEL[audience]}`)
            .setChecked(current.source === "property" && current.audience === audience)
            .onClick(() => void this.setAudience(file, audience)),
        );
      }
      if (current.source === "property") {
        menu.addItem((item) => item.setTitle("Remove mark").onClick(() => void this.setAudience(file, null)));
      }
      menu.addSeparator();
      this.addFolderItems(menu, parentOf(file.path));
    } else if (file instanceof TFolder) {
      const current = this.getFolderRule(file.path);
      for (const audience of AUDIENCES) {
        menu.addItem((item) =>
          item
            .setTitle(`Whole folder: ${AUDIENCE_LABEL[audience]}`)
            .setChecked(current?.audience === audience)
            .onClick(() => void this.setFolderRule(file.path, audience)),
        );
      }
      if (current) {
        menu.addItem((item) => item.setTitle("Remove folder rule").onClick(() => void this.setFolderRule(file.path, null)));
      }
      menu.addSeparator();
      this.addFolderItems(menu, file.path);
    }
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

  private updateStatusBar(): void {
    if (!this.statusBar) return;
    const count = this.scanner.files.length;
    this.statusBar.toggle(count > 0);
    this.statusBar.setText(`! ${count} ${count === 1 ? "script or file" : "scripts & files"}`);
    this.statusBar.setAttribute("aria-label", "Scripts and other files that are easy to miss in Obsidian. Click to see them.");
  }

  // --- Keeping paths right when things move ---------------------------------

  /** Keeps folder rules, project links and the config note pointing at the right place after a rename or move. */
  private async onRename(file: TAbstractFile, oldPath: string): Promise<void> {
    if (file instanceof TFile && oldPath === this.configNote.path) {
      this.configPath = file.path;
      await this.saveStored();
    }
    if (file instanceof TFolder) {
      const moved = (path: string): string | null => {
        if (path === oldPath) return file.path;
        return path.startsWith(`${oldPath}/`) ? file.path + path.slice(oldPath.length) : null;
      };
      const affected =
        this.settings.rules.some((rule) => rule.scope === "path" && moved(rule.folder) !== null) ||
        this.settings.projects.some((link) => moved(link.folder) !== null);
      if (affected) {
        for (const rule of this.settings.rules) {
          if (rule.scope === "path") rule.folder = moved(rule.folder) ?? rule.folder;
        }
        for (const link of this.settings.projects) {
          const next = moved(link.folder);
          if (next === null) continue;
          // A rename carries an existing approval along. It never grants a new one.
          const wasApproved = this.approved.has(projectSignature(link));
          link.folder = next;
          if (wasApproved) this.approved.add(projectSignature(link));
        }
        this.refresh();
        this.persist();
      }
    }
    this.rescanSoon();
  }

  private async onDelete(file: TAbstractFile): Promise<void> {
    if (file instanceof TFolder) {
      const gone = (path: string): boolean => path === file.path || path.startsWith(`${file.path}/`);
      const affected =
        this.settings.rules.some((rule) => rule.scope === "path" && gone(rule.folder)) ||
        this.settings.projects.some((link) => gone(link.folder));
      if (affected) {
        await this.update((settings) => {
          settings.rules = settings.rules.filter((rule) => rule.scope !== "path" || !gone(rule.folder));
          settings.projects = settings.projects.filter((link) => !gone(link.folder));
        });
      }
    }
    this.rescanSoon();
  }
}
