import { ItemView, Keymap, Platform, type TFile, type WorkspaceLeaf } from "obsidian";
import { AUDIENCES, type Resolution } from "./audience.ts";
import { KIND_LABEL, describeKinds, formatSize, type ExtraFile, type Kind } from "./files.ts";
import { AUDIENCE_LABEL } from "./labels";
import { fileManagerLabel } from "./launcher";
import type AudiencePlugin from "./main";
import { renderLaunchButtons, timeAgo } from "./ui";

export const VIEW_TYPE = "audience-view";

type Tab = "files" | "human" | "ai" | "unsorted";
type AudienceTab = Exclude<Tab, "files">;

const TABS: readonly Tab[] = ["files", "human", "ai", "unsorted"];

const TAB_LABEL: Record<Tab, string> = {
  files: "Scripts & files",
  human: "For me",
  ai: "For AI",
  unsorted: "Unsorted",
};

const TAB_HINT: Record<Tab, string> = {
  files:
    "Scripts, documents and other files that are not notes, including the ones Obsidian leaves out of its file list. " +
    "Click a file to look at it, or start an AI in its folder.",
  human: "Notes written for you to read. Notes marked “both” appear here too.",
  ai: "Notes written for AI agents, such as playbooks, logs and memory. Notes marked “both” appear here too.",
  unsorted: "Notes nobody has marked yet. Mark one note at a time, or a whole folder at once.",
};

const TAB_EMPTY: Record<Tab, string> = {
  files: "No scripts or other hidden files were found in this vault.",
  human: "Nothing is marked for you yet.",
  ai: "Nothing is marked for AI yet.",
  unsorted: "Everything in this vault is sorted.",
};

/** Groups open by default only when the whole tab is short enough to read at a glance. */
const AUTO_EXPAND_LIMIT = 50;
const ROOT_LABEL = "Vault root";

interface Entry {
  file: TFile;
  resolution: Resolution;
}

export class AudienceView extends ItemView {
  private tab: Tab = "files";
  /** Groups the user opened or closed by hand, keyed by tab and folder. */
  private readonly toggled = new Map<string, boolean>();
  private scrollToFolder: string | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: AudiencePlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Audience";
  }

  getIcon(): string {
    return "users";
  }

  async onOpen(): Promise<void> {
    this.render();
    void this.plugin.rescan();
  }

  /** Switches to the files list with one folder, and everything under it, opened. */
  focusFolder(folder: string): void {
    this.tab = "files";
    for (const file of this.plugin.scanner.filesUnder(folder)) this.toggled.set(`files:${file.folder}`, true);
    this.scrollToFolder = folder;
    this.render();
  }

  render(): void {
    const root = this.contentEl;
    const scrollTop = root.scrollTop;
    root.empty();
    root.addClass("audience-view");

    const buckets = this.collect();
    const counts: Record<Tab, number> = {
      files: this.plugin.scanner.files.length,
      human: buckets.human.length,
      ai: buckets.ai.length,
      unsorted: buckets.unsorted.length,
    };
    this.renderTabs(root, counts);
    root.createEl("p", { cls: "audience-hint", text: TAB_HINT[this.tab] });

    if (this.tab === "files") this.renderFiles(root);
    else this.renderAudience(root, buckets[this.tab]);

    root.scrollTop = scrollTop;
    if (this.scrollToFolder !== null) {
      const wanted = this.scrollToFolder;
      this.scrollToFolder = null;
      const groups = Array.from(root.querySelectorAll<HTMLElement>(".audience-group"));
      const target = groups.find((group) => {
        const folder = group.dataset.folder ?? "";
        return wanted === "" || folder === wanted || folder.startsWith(`${wanted}/`);
      });
      target?.scrollIntoView({ block: "start" });
    }
  }

  private collect(): Record<AudienceTab, Entry[]> {
    const buckets: Record<AudienceTab, Entry[]> = { human: [], ai: [], unsorted: [] };
    // Flagged files have their own list, so they are left out of the three audience lists.
    const flagged = new Set(this.plugin.scanner.files.map((file) => file.path));
    for (const file of this.app.vault.getFiles()) {
      if (flagged.has(file.path)) continue;
      const entry: Entry = { file, resolution: this.plugin.resolve(file) };
      const { audience } = entry.resolution;
      if (audience === null) buckets.unsorted.push(entry);
      if (audience === "human" || audience === "both") buckets.human.push(entry);
      if (audience === "ai" || audience === "both") buckets.ai.push(entry);
    }
    return buckets;
  }

  private renderTabs(root: HTMLElement, counts: Record<Tab, number>): void {
    const tabs = root.createDiv({ cls: "audience-tabs", attr: { role: "tablist" } });
    for (const tab of TABS) {
      const active = tab === this.tab;
      const button = tabs.createEl("button", {
        cls: "audience-tab",
        attr: { role: "tab", "aria-selected": String(active) },
      });
      button.toggleClass("is-active", active);
      button.createSpan({ text: TAB_LABEL[tab] });
      button.createSpan({ cls: "audience-count", text: String(counts[tab]) });
      button.addEventListener("click", () => {
        this.tab = tab;
        this.contentEl.scrollTop = 0;
        this.render();
      });
    }
  }

  // --- Scripts & files ------------------------------------------------------

  private renderFiles(root: HTMLElement): void {
    const { scanner } = this.plugin;
    const toolbar = root.createDiv({ cls: "audience-toolbar" });
    const rescan = toolbar.createEl("button", {
      text: "Look again",
      attr: { "aria-label": "Search the vault again for scripts and other hidden files" },
    });
    rescan.addEventListener("click", () => void this.plugin.rescan());

    if (scanner.files.length === 0) {
      root.createEl("p", { cls: "audience-empty", text: TAB_EMPTY.files });
      return;
    }

    const groups = new Map<string, ExtraFile[]>();
    for (const file of scanner.files) {
      const group = groups.get(file.folder);
      if (group) group.push(file);
      else groups.set(file.folder, [file]);
    }
    for (const group of groups.values()) group.sort((a, b) => b.mtime - a.mtime);
    const ordered = [...groups.entries()].sort((a, b) => (b[1][0]?.mtime ?? 0) - (a[1][0]?.mtime ?? 0));

    const list = root.createDiv({ cls: "audience-list" });
    const openByDefault = scanner.files.length <= AUTO_EXPAND_LIMIT;
    for (const [folder, files] of ordered) this.renderFileGroup(list, folder, files, openByDefault);
  }

  private renderFileGroup(list: HTMLElement, folder: string, files: ExtraFile[], openByDefault: boolean): void {
    const byKind: Partial<Record<Kind, number>> = {};
    for (const file of files) byKind[file.kind] = (byKind[file.kind] ?? 0) + 1;

    const { body } = this.createGroup(list, `files:${folder}`, folder, describeKinds(byKind), openByDefault, (el) => {
      renderLaunchButtons(this.plugin, el, { folder });
      for (const file of files) this.renderFileRow(el, file);
    });
    body.parentElement?.setAttribute("data-folder", folder);
  }

  private renderFileRow(body: HTMLElement, file: ExtraFile): void {
    const row = body.createDiv({ cls: "audience-row" });
    const main = row.createDiv({ cls: "audience-row-main" });
    const name = main.createEl("a", { cls: "audience-row-name", text: file.name, href: "#" });
    name.addEventListener("click", (event) => {
      event.preventDefault();
      void this.plugin.openExtra(file);
    });

    const meta = main.createDiv({ cls: "audience-row-meta" });
    meta.createSpan({ cls: "audience-chip", text: KIND_LABEL[file.kind].one });
    if (!file.openable) meta.createSpan({ cls: "audience-chip mod-hidden", text: "not shown by Obsidian" });
    if (file.size > 0) meta.createSpan({ text: formatSize(file.size) });
    const changed = timeAgo(file.mtime);
    if (changed) meta.createSpan({ text: changed });

    if (!Platform.isDesktopApp) return;
    const actions = row.createDiv({ cls: "audience-row-actions" });
    const open = actions.createEl("button", {
      text: "Open in its app",
      attr: { "aria-label": `Open ${file.name} in the app your computer normally uses for it` },
    });
    open.addEventListener("click", () => this.plugin.launcher.openInDefaultApp(file.path));
    const reveal = actions.createEl("button", {
      text: fileManagerLabel(),
      attr: { "aria-label": `Show where ${file.name} is on disk` },
    });
    reveal.addEventListener("click", () => this.plugin.launcher.showInFileManager(file.path));
  }

  // --- For me / For AI / Unsorted -------------------------------------------

  private renderAudience(root: HTMLElement, entries: Entry[]): void {
    if (entries.length === 0) {
      root.createEl("p", { cls: "audience-empty", text: TAB_EMPTY[this.tab] });
      return;
    }
    const list = root.createDiv({ cls: "audience-list" });
    const openByDefault = entries.length <= AUTO_EXPAND_LIMIT;
    for (const [folder, group] of groupByFolder(entries)) {
      const newest = group[0];
      const changed = newest ? timeAgo(newest.file.stat.mtime) : "";
      const meta = changed ? `${group.length}, changed ${changed}` : String(group.length);
      this.createGroup(list, `${this.tab}:${folder}`, folder, meta, openByDefault, (body) => {
        if (folder !== "") this.renderFolderMarks(body, folder);
        for (const entry of group) this.renderNoteRow(body, entry);
      });
    }
  }

  private renderFolderMarks(body: HTMLElement, folder: string): void {
    const current = this.plugin.getFolderRule(folder);
    const row = body.createDiv({ cls: "audience-actions" });
    row.createSpan({ cls: "audience-actions-label", text: "Whole folder:" });
    for (const audience of AUDIENCES) {
      const active = current?.audience === audience;
      const button = row.createEl("button", {
        text: AUDIENCE_LABEL[audience],
        attr: {
          "aria-pressed": String(active),
          "aria-label": active
            ? `Remove the folder rule from ${folder}`
            : `Treat every unmarked file in ${folder} as: ${AUDIENCE_LABEL[audience]}`,
        },
      });
      button.toggleClass("mod-cta", active);
      button.addEventListener("click", () => void this.plugin.setFolderRule(folder, active ? null : audience));
    }
  }

  private renderNoteRow(body: HTMLElement, entry: Entry): void {
    const { file, resolution } = entry;
    const isNote = file.extension === "md";
    const row = body.createDiv({ cls: "audience-row" });

    const main = row.createDiv({ cls: "audience-row-main" });
    const name = main.createEl("a", { cls: "audience-row-name", text: isNote ? file.basename : file.name, href: "#" });
    name.addEventListener("click", (event) => {
      event.preventDefault();
      void this.app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file);
    });

    const meta = main.createDiv({ cls: "audience-row-meta" });
    meta.createSpan({ text: timeAgo(file.stat.mtime) });
    for (const chip of chipsFor(resolution, isNote)) meta.createSpan({ cls: "audience-chip", text: chip });

    if (!isNote) return;
    const actions = row.createDiv({ cls: "audience-row-actions" });
    for (const audience of AUDIENCES) {
      const active = resolution.source === "property" && resolution.audience === audience;
      const button = actions.createEl("button", {
        text: AUDIENCE_LABEL[audience],
        attr: {
          "aria-pressed": String(active),
          "aria-label": active
            ? `Remove the mark from ${file.basename}`
            : `Mark ${file.basename} as: ${AUDIENCE_LABEL[audience]}`,
        },
      });
      button.toggleClass("mod-cta", active);
      button.addEventListener("click", () => void this.plugin.setAudience(file, active ? null : audience));
    }
  }

  // --- Shared ---------------------------------------------------------------

  /** A collapsible folder section. Its rows are only built when it is first opened. */
  private createGroup(
    list: HTMLElement,
    key: string,
    folder: string,
    meta: string,
    openByDefault: boolean,
    fill: (body: HTMLElement) => void,
  ): { body: HTMLElement } {
    const group = list.createEl("details", { cls: "audience-group" });
    group.open = this.toggled.get(key) ?? openByDefault;

    const summary = group.createEl("summary", { cls: "audience-group-summary" });
    summary.createSpan({ cls: "audience-group-name", text: folder === "" ? ROOT_LABEL : folder });
    summary.createSpan({ cls: "audience-group-meta", text: meta });
    for (const label of this.plugin.scanner.markers.get(folder) ?? []) {
      const chip = summary.createSpan({ cls: "audience-chip", text: label });
      const help = this.plugin.settings.markers.find((marker) => marker.label === label)?.help;
      if (help) chip.setAttribute("aria-label", help);
    }

    const body = group.createDiv({ cls: "audience-group-body" });
    let filled = false;
    const fillOnce = (): void => {
      if (filled) return;
      filled = true;
      fill(body);
    };
    if (group.open) fillOnce();
    group.addEventListener("toggle", () => {
      this.toggled.set(key, group.open);
      if (group.open) fillOnce();
    });
    return { body };
  }
}

function chipsFor(resolution: Resolution, isNote: boolean): string[] {
  const chips: string[] = [];
  if (resolution.audience === "both") chips.push("both");
  if (resolution.source === "rule") chips.push("from a folder rule");
  if (resolution.invalid !== undefined) chips.push(`unrecognised value: ${resolution.invalid}`);
  if (!isNote) chips.push("not a note, use a folder rule");
  return chips;
}

/** Newest files first within a folder, and folders with the newest change first. "" is the vault root. */
function groupByFolder(entries: Entry[]): [string, Entry[]][] {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const parent = entry.file.parent;
    const folder = !parent || parent.isRoot() ? "" : parent.path;
    const group = groups.get(folder);
    if (group) group.push(entry);
    else groups.set(folder, [entry]);
  }
  for (const group of groups.values()) group.sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);

  const newest = (group: Entry[]): number => group[0]?.file.stat.mtime ?? 0;
  return [...groups.entries()].sort((a, b) => newest(b[1]) - newest(a[1]));
}
