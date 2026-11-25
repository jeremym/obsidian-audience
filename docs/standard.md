# The audience standard

A way to say who a file in a notes vault was written for: the human, or the AI.
It is one property, so it works in any Markdown tool and does not depend on this plugin.

## The property

Put `audience` in the frontmatter (the settings block at the top of a note):

```yaml
---
audience: ai
---
```

| Value | Meaning |
|---|---|
| `human` | Written for a person to read. |
| `ai` | Written for AI agents: playbooks, logs, memory, instructions. |
| `both` | Meant for either. |
| *(missing)* | Unsorted. Nobody has said yet. |

- Values are lower case. Readers should ignore case and surrounding spaces.
- A list containing `human` and `ai` means `both`.
- Any other value is unrecognised. Treat the note as if the property were missing, and tell the user.

## Folder rules

A folder can set a default for the files inside it, so not every file needs the property.
Folder rules are also the only way to cover files that have no frontmatter, such as scripts or databases.

There are two kinds:

- **Exact folder**: one folder, by its path, and everything under it.
- **Folder name**: any folder with that name, wherever it is. Names are compared ignoring case.

## Which answer wins

1. The note's own `audience` property.
2. The rule on the closest folder. On the same folder, an exact-folder rule beats a folder-name rule.
3. Otherwise the file is unsorted.

## For agents writing into a vault

- Set `audience` on every note you create.
- Use `ai` for your own working material, `human` for anything written for the person, `both` when it serves either.
- Do not change the `audience` of a note you did not create unless asked.

## What this is not

- It does not say who wrote the note. A person can write a note for the AI, and an agent can write one for the person.
- It is not tied to any notes format. It can sit alongside OKF, a table of contents note, or nothing at all.
