# Mini Graph

An Obsidian plugin that draws a small local graph of the active note in the sidebar. `README.md` describes the features, the visual harness and the release steps.

## Layout

- `src/graph.ts`, `src/layout.ts`: pure logic. Keep them free of Obsidian imports.
- `src/renderer.ts`: canvas renderer and interaction.
- `src/view.ts`, `src/settings.ts`, `src/main.ts`: Obsidian plumbing.
- `dev/`: a harness that runs the real modules on a fake vault, without Obsidian.

## Checks

```bash
npm run typecheck
npm test
npm run test:drag    # drag gestures in headless Chromium; run after changing interaction
npm run screenshot   # images in dev/shots; look at them after a visual change
```

`npm run build` and `npm run dev` write `main.js`, which is symlinked into the owner's real vault. So is `styles.css`. A build or a style edit therefore changes the plugin they use every day: build only once the checks pass, and say that you did.

## Rules

- Check `git status` first. Uncommitted changes you did not make are the owner's work: never discard them or include them in your commits.
- Commit only when asked, on a feature branch.
- Releases are the owner's: do not bump the version, tag or push.
- Add or update tests for changed behaviour. Never weaken a test to make it pass.
- Take colours from Obsidian theme variables, so light and custom themes keep working.
- The plugin makes no network requests, and changes the vault only on an explicit user action. Keep both true; the README promises them.
- Update `README.md` when user-facing behaviour changes.
