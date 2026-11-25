import { ItemView, Keymap, type TFile, type WorkspaceLeaf } from "obsidian";
import { AUDIENCES, type Audience, type Resolution } from "./audience";
import { AUDIENCE_LABEL } from "./labels";
import type AudiencePlugin from "./main";

export const VIEW_TYPE = "audience-view";

type Tab = "human" | "ai" | "unsorted";

const TABS: readonly Tab[] = ["human", "ai", "unsorted"];

const TAB_LABEL: Record<Tab, string> = {
  human: "For me",
  ai: "For AI",
  unsorted: "Unsorted",
};

const TAB_HINT: Record<Tab, string> = {
  human: "Notes written for you to read. Notes marked “both” appear here too.",
  ai: "Notes written for AI agents, such as playbooks, logs and memory. Notes marked “both” appear here too.",
  unsorted: "Files nobody has marked yet. Mark one note at a time, or a whole folder at once.",
};

const TAB_EMPTY: Record<Tab, string> = {
  human: "Nothing is marked for you yet.",
  ai: "Nothing is marked for AI yet.",
  unsorted: "Everything in this vault is sorted.",
};

/** Groups open by default only when the whole tab is short enough to read at a glance. */
const AUTO_EXPAND_LIMIT = 50;
const ROOT = "/";

interface Entry {
  file: TFile;
  resolution: Resolution;
}

export class AudienceView extends ItemView {
  private tab: Tab = "unsorted";
  /** Groups the user opened or closed by hand, keyed by tab and folder. */
  private readonly toggled = new Map<string, boolean>();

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
  }

  render(): void {
    const root = this.contentEl;
    const scrollTop = root.scrollTop;
    root.empty();
    root.addClass("audience-view");

    const buckets = this.collect();
    this.renderTabs(root, buckets);
    root.createEl("p", { cls: "audience-hint", text: TAB_HINT[this.tab] });

    const entries = buckets[this.tab];
    if (entries.length === 0) {
      root.createEl("p", { cls: "audience-empty", text: TAB_EMPTY[this.tab] });
      return;
    }

    const list = root.createDiv({ cls: "audience-list" });
    const openByDefault = entries.length <= AUTO_EXPAND_LIMIT;
    for (const [folder, group] of groupByFolder(entries)) {
      this.renderGroup(list, folder, group, openByDefault);
    }
    root.scrollTop = scrollTop;
  }

  private collect(): Record<Tab, Entry[]> {
    const buckets: Record<Tab, Entry[]> = { human: [], ai: [], unsorted: [] };
    for (const file of this.app.vault.getFiles()) {
      const entry: Entry = { file, resolution: this.plugin.resolve(file) };
      const { audience } = entry.resolution;
      if (audience === null) buckets.unsorted.push(entry);
      if (audience === "human" || audience === "both") buckets.human.push(entry);
      if (audience === "ai" || audience === "both") buckets.ai.push(entry);
    }
    return buckets;
  }

  private renderTabs(root: HTMLElement, buckets: Record<Tab, Entry[]>): void {
    const tabs = root.createDiv({ cls: "audience-tabs", attr: { role: "tablist" } });
    for (const tab of TABS) {
      const active = tab === this.tab;
      const button = tabs.createEl("button", {
        cls: "audience-tab",
        attr: { role: "tab", "aria-selected": String(active) },
      });
      button.toggleClass("is-active", active);
      button.createSpan({ text: TAB_LABEL[tab] });
      button.createSpan({ cls: "audience-count", text: String(buckets[tab].length) });
      button.addEventListener("click", () => {
        this.tab = tab;
        this.contentEl.scrollTop = 0;
        this.render();
      });
    }
  }

  private renderGroup(list: HTMLElement, folder: string, entries: Entry[], openByDefault: boolean): void {
    const key = `${this.tab}:${folder}`;
    const group = list.createEl("details", { cls: "audience-group" });
    group.open = this.toggled.get(key) ?? openByDefault;

    const summary = group.createEl("summary", { cls: "audience-group-summary" });
    summary.createSpan({ cls: "audience-group-name", text: folder === ROOT ? "Vault root" : folder });
    const newest = entries[0];
    const changed = newest ? `, changed ${timeAgo(newest.file.stat.mtime)}` : "";
    summary.createSpan({ cls: "audience-group-meta", text: `${entries.length}${changed}` });

    const body = group.createDiv({ cls: "audience-group-body" });
    let rendered = false;
    const fill = (): void => {
      if (rendered) return;
      rendered = true;
      if (folder !== ROOT) this.renderFolderActions(body, folder);
      for (const entry of entries) this.renderRow(body, entry);
    };
    if (group.open) fill();

    group.addEventListener("toggle", () => {
      this.toggled.set(key, group.open);
      if (group.open) fill();
    });
  }

  private renderFolderActions(body: HTMLElement, folder: string): void {
    const current = this.plugin.getFolderRule(folder);
    const row = body.createDiv({ cls: "audience-folder-actions" });
    row.createSpan({ cls: "audience-folder-label", text: "Whole folder:" });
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

  private renderRow(body: HTMLElement, entry: Entry): void {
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
}

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

/** "2 hours ago", "yesterday", "3 months ago". */
function timeAgo(timestamp: number): string {
  const elapsed = Date.now() - timestamp;
  for (const [unit, size] of UNITS) {
    if (elapsed >= size) return RELATIVE.format(-Math.floor(elapsed / size), unit);
  }
  return "just now";
}

function chipsFor(resolution: Resolution, isNote: boolean): string[] {
  const chips: string[] = [];
  if (resolution.audience === "both") chips.push("both");
  if (resolution.source === "rule") chips.push("from a folder rule");
  if (resolution.invalid !== undefined) chips.push(`unrecognised value: ${resolution.invalid}`);
  if (!isNote) chips.push("not a note, use a folder rule");
  return chips;
}

/** Newest files first within a folder, and folders with the newest change first. */
function groupByFolder(entries: Entry[]): [string, Entry[]][] {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const folder = entry.file.parent?.path ?? ROOT;
    const group = groups.get(folder);
    if (group) group.push(entry);
    else groups.set(folder, [entry]);
  }
  for (const group of groups.values()) group.sort((a, b) => b.file.stat.mtime - a.file.stat.mtime);

  const newest = (group: Entry[]): number => group[0]?.file.stat.mtime ?? 0;
  return [...groups.entries()].sort((a, b) => newest(b[1]) - newest(a[1]));
}
