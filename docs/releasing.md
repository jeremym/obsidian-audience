# Releasing and submitting

## Each release

1. Bump `version` in `manifest.json` and `package.json`, and add the version to `versions.json` (version → `minAppVersion`).
2. `pnpm test && pnpm build`.
3. Commit, then tag with the exact version and **no “v”**: `git tag 0.4.0 && git push origin main 0.4.0`.
4. The Release workflow builds and attaches `main.js`, `manifest.json` and `styles.css`. It fails if the tag and the manifest disagree.

## Getting listed in Obsidian's community plugins (checked November 2026)

Obsidian no longer takes pull requests to `obsidian-releases`. Plugins are submitted through the
**Community directory** at community.obsidian.md, and an automated scanner reviews them.

- [x] Public GitHub repo with `README.md`, `LICENSE` and `manifest.json` at the root.
- [x] `id` is `audience`: lower case, no “obsidian”, does not end in “plugin”, not taken in `community-plugins.json`. It cannot change after publishing.
- [x] `description`: under 250 characters, ends with a period, does not say “Obsidian”, starts with a verb.
- [x] `isDesktopOnly: true`, because the plugin uses Node and Electron to start terminals.
- [x] `author` and `authorUrl` set. No `fundingUrl`.
- [x] `versions.json` present.
- [x] README discloses what happens outside the vault: running commands, temporary scripts, linked project folders, git worktrees, no network.
- [x] Obsidian's lint rules (`eslint-plugin-obsidianmd`, recommended set) report no errors. Two warnings remain: Node modules loaded inside functions, and the settings tab not yet using the newer declarative settings API.
- [x] First release published (tag `0.4.0`) with the three files attached.
- [ ] Sign in at community.obsidian.md with an Obsidian account and connect GitHub.
- [ ] Plugins → New plugin → the repo URL. Agree to the developer policies.
- [ ] The automated review starts on submit. To rerun it: open the entry under “Your entries” → **…** → **Request review**. To scan a branch without a release: the entry's page → **Review branch** (in “Fix a failed review”). Both only exist after submitting.
- [ ] Read the scanner's report: Manifest, Releases, Source code, Build verification. Errors block listing; warnings do not. Fix by publishing a new, higher release.
- [ ] Build verification runs `pnpm build` / `npm run build` and compares the output with the release. If the scanner cannot run TypeScript 7's `tsc`, move `typecheck` out of `build`.
- [ ] Once listed, post in the Obsidian forum (Share & showcase) and Discord `#updates`.

## Lint locally

The lint rules need TypeScript 5 or 6, and this repo uses TypeScript 7, so they run from a separate folder:

```sh
mkdir /tmp/lint && cd /tmp/lint && pnpm init
pnpm add -D eslint@9 typescript-eslint eslint-plugin-obsidianmd typescript@5 obsidian @types/node
rsync -a --exclude node_modules --exclude .git ~/path/to/audience-plugin/ repo/
ln -s /tmp/lint/node_modules repo/node_modules
# add repo/eslint.config.mjs with obsidianmd.configs.recommended, then:
cd repo && ../node_modules/.bin/eslint .
```
