import { describeKinds } from "./files.ts";
import type AudiencePlugin from "./main";

const BADGE_CLASS = "audience-badge";
const FOLDER_ROW = ".nav-folder-title[data-path]";

/**
 * Puts a “!” badge on folders in Obsidian's file list that hold files Obsidian is not showing.
 * Obsidian has no official way to do this, so the badge is added to the page directly and
 * put back whenever Obsidian redraws the list. If Obsidian changes its file list, the badge
 * may stop appearing; the Audience tab does not depend on it.
 */
export class ExplorerBadges {
  private readonly watched = new Map<HTMLElement, { observer: MutationObserver; onClick: (event: MouseEvent) => void }>();
  private frame = 0;

  constructor(private readonly plugin: AudiencePlugin) {}

  /** Finds every open file list, starts watching any new ones, and redraws the badges. */
  refresh(): void {
    const current = new Set<HTMLElement>();
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("file-explorer")) {
      const container = leaf.view.containerEl;
      current.add(container);
      if (!this.watched.has(container)) this.watch(container);
      this.decorate(container);
    }
    for (const [container, entry] of this.watched) {
      if (current.has(container)) continue;
      this.unwatch(container, entry);
    }
  }

  detach(): void {
    window.cancelAnimationFrame(this.frame);
    for (const [container, entry] of this.watched) this.unwatch(container, entry);
  }

  private watch(container: HTMLElement): void {
    const observer = new MutationObserver(() => {
      window.cancelAnimationFrame(this.frame);
      this.frame = window.requestAnimationFrame(() => {
        for (const watched of this.watched.keys()) this.decorate(watched);
      });
    });
    observer.observe(container, { childList: true, subtree: true });

    // One listener for the whole list, because Obsidian replaces the rows as it redraws.
    const onClick = (event: MouseEvent): void => {
      const badge = (event.target as HTMLElement | null)?.closest<HTMLElement>(`.${BADGE_CLASS}`);
      const folder = badge?.closest<HTMLElement>(FOLDER_ROW)?.dataset.path;
      if (!badge || folder === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      this.plugin.showFolderMenu(folder, event);
    };
    container.addEventListener("click", onClick, true);
    this.watched.set(container, { observer, onClick });
  }

  private unwatch(container: HTMLElement, entry: { observer: MutationObserver; onClick: (event: MouseEvent) => void }): void {
    entry.observer.disconnect();
    container.removeEventListener("click", entry.onClick, true);
    container.querySelectorAll(`.${BADGE_CLASS}`).forEach((badge) => badge.remove());
    this.watched.delete(container);
  }

  /** Only touches the page where something actually needs to change, so it never triggers itself in a loop. */
  private decorate(container: HTMLElement): void {
    const { summaries } = this.plugin.scanner;
    for (const row of Array.from(container.querySelectorAll<HTMLElement>(FOLDER_ROW))) {
      const summary = summaries.get(row.dataset.path ?? "");
      const existing = row.querySelector<HTMLElement>(`:scope > .${BADGE_CLASS}`);
      if (!summary || summary.total === 0) {
        existing?.remove();
        continue;
      }

      const text = `! ${summary.total}`;
      const noun = summary.total === 1 ? "file" : "files";
      const label = `${summary.total} ${noun} to look at here: ${describeKinds(summary.byKind)}. Click for options.`;
      const badge = existing ?? row.createSpan({ cls: BADGE_CLASS });
      if (badge.textContent !== text) badge.textContent = text;
      if (badge.getAttribute("aria-label") !== label) badge.setAttribute("aria-label", label);
    }
  }
}
