import { Modal, Setting, type App, type ButtonComponent } from "obsidian";

interface Detail {
  label: string;
  value: string;
}

class ConfirmModal extends Modal {
  private confirmed = false;

  constructor(
    app: App,
    private readonly options: { title: string; intro: string; details: Detail[]; confirmText: string },
    private readonly done: (confirmed: boolean) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { title, intro, details, confirmText } = this.options;
    this.setTitle(title);
    this.contentEl.createEl("p", { text: intro });

    const list = this.contentEl.createEl("dl", { cls: "audience-details" });
    for (const detail of details) {
      list.createEl("dt", { text: detail.label });
      list.createEl("dd").createEl("code", { text: detail.value });
    }

    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) =>
        button
          .setButtonText(confirmText)
          .setCta()
          .onClick(() => {
            this.confirmed = true;
            this.close();
          }),
      );
  }

  onClose(): void {
    this.done(this.confirmed);
  }
}

/** Shows exactly what is about to happen and resolves true only if the user agrees. */
export function confirm(
  app: App,
  options: { title: string; intro: string; details: Detail[]; confirmText: string },
): Promise<boolean> {
  return new Promise((resolve) => new ConfirmModal(app, options, resolve).open());
}

interface TextOptions {
  title: string;
  description: string;
  value: string;
  placeholder?: string;
  confirmText: string;
  /** Returns a message when the value cannot be accepted. */
  validate?: (value: string) => string | null;
  /** Adds a button that fills the field, for example from a folder picker. */
  browse?: { label: string; pick: () => Promise<string | null> };
  /**
   * Called on every keystroke. The message is shown under the field, so the user sees what
   * will happen before agreeing. When blocked, the confirm button is switched off.
   */
  check?: (value: string) => { message: string; blocked: boolean };
  /** A choice shown above the text field. */
  choice?: { label: string; description: string; options: string[]; value: string };
}

export interface TextResult {
  value: string;
  choice: string;
}

class TextModal extends Modal {
  private result: TextResult | null = null;

  constructor(
    app: App,
    private readonly options: TextOptions,
    private readonly done: (result: TextResult | null) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { options } = this;
    let value = options.value;
    let choice = options.choice?.value ?? "";
    this.setTitle(options.title);

    if (options.choice) {
      const { label, description, options: choices } = options.choice;
      new Setting(this.contentEl)
        .setName(label)
        .setDesc(description)
        .addDropdown((dropdown) => {
          for (const item of choices) dropdown.addOption(item, item);
          dropdown.setValue(choice).onChange((next) => (choice = next));
        });
    }

    const error = createEl("p", { cls: "audience-error" });
    const status = createEl("p", { cls: "audience-check" });
    let confirmButton: ButtonComponent | null = null;
    const recheck = (): boolean => {
      if (!options.check) return true;
      const { message, blocked } = options.check(value.trim());
      status.setText(message);
      status.toggleClass("mod-blocked", blocked);
      confirmButton?.setDisabled(blocked);
      return !blocked;
    };
    const submit = (): void => {
      if (!recheck()) return;
      const problem = options.validate?.(value.trim()) ?? null;
      if (problem) {
        error.setText(problem);
        return;
      }
      this.result = { value: value.trim(), choice };
      this.close();
    };

    const field = new Setting(this.contentEl).setDesc(options.description).setClass("audience-text-field");
    field.addText((input) => {
      input
        .setPlaceholder(options.placeholder ?? "")
        .setValue(value)
        .onChange((next) => {
          value = next;
          error.setText("");
          recheck();
        });
      input.inputEl.addEventListener("keydown", (event) => {
        if (event.key === "Enter") submit();
      });
      window.setTimeout(() => input.inputEl.focus(), 0);

      if (options.browse) {
        const { label, pick } = options.browse;
        field.addButton((button) =>
          button.setButtonText(label).onClick(async () => {
            const picked = await pick();
            if (picked) {
              value = picked;
              input.setValue(picked);
              recheck();
            }
          }),
        );
      }
    });

    if (options.check) this.contentEl.appendChild(status);
    this.contentEl.appendChild(error);
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) => {
        confirmButton = button.setButtonText(options.confirmText).setCta().onClick(submit);
      });
    recheck();
  }

  onClose(): void {
    this.done(this.result);
  }
}

/** Asks for one line of text. Resolves null if the user cancels. */
export function askText(app: App, options: TextOptions): Promise<TextResult | null> {
  return new Promise((resolve) => new TextModal(app, options, resolve).open());
}
