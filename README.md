# Mini Graph

A small local graph for Obsidian's sidebar. It shows the active note in the centre and the notes it is directly connected to: outgoing links, backlinks, and notes linked both ways. Optionally it adds a second hop.

## Features

- **Split** layout puts outgoing links on the right and backlinks on the left, with two-way links above and below. **Ring** spreads all neighbours evenly.
- **2D or 3D.** The 3D view is a hand-drawn projection on a plain canvas and can spin slowly.
- **Depth 1 or 2.** Second-degree notes are placed next to the neighbour that introduced them.
- Hover a node to highlight its links and see its folder, link counts and how it relates to the centre. Hold Ctrl/Cmd for Page Preview.
- Click a node to open it. Ctrl/Cmd-click or middle-click opens it in a new tab. Right-click opens the usual file menu. Clicking a note that doesn't exist yet creates it.
- Drag to pan (2D) or orbit (3D). Right-drag, or Shift-drag from empty space, pans in both. Right-click without dragging opens the file menu. Scroll to zoom toward the cursor, with inertia. Double-click empty space to reset the view.
- **Shift-drag from a node** to link it. Drop on another note to add a link to the dragged note under that note's `# Backlinks` heading (created if missing). Drop on empty space and type a name: an existing note gets the link, otherwise a new note is created with it. Escape or clicking elsewhere cancels.
- **Follow** mode re-centres on whatever note you open. **Pin** keeps the current centre. Back and forward buttons step through the centres you visited.
- **Orphans** button: shows notes with no links to or from other notes as an outer ring, and lists them below the graph. Shift-drag to connect one. Daily notes are included unless their filter is off.
- Filters: Outgoing, Backlinks, Unresolved, Daily notes, Attachments, Links between neighbours, All labels.
- Below the graph, text lists of outgoing links and backlinks. The lists take up to a fifth of the pane and scroll; drag the bar above them to resize, double-click it to reset. They list every link, even when a hub note has more neighbours than the graph draws.
- Colours come from the theme (`--color-purple`, `--color-cyan`, `--color-orange`, `--text-*`), so light themes and custom themes work.

## Installation

Once the plugin is in the community directory: Settings → Community plugins → Browse → search for "Mini Graph" → Install → Enable.

To install a build by hand, download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/viocost/obsidian-minigraph/releases/latest) into `<vault>/.obsidian/plugins/mini-graph/` and enable the plugin in Settings → Community plugins.

## Settings

Defaults for new panes (view, depth, layout, spin and its speed in degrees per second), default filters, how many neighbours are drawn, whether the link lists are shown, and how daily notes are recognised.

## Privacy

Mini Graph draws from your vault's link index and list of notes, which Obsidian already keeps. It makes no network requests and collects no data. It changes your vault only when you ask it to: Shift-dragging a link adds a backlink to a note or creates one, and clicking a note that doesn't exist yet creates it. Its only stored data is its settings and per-pane state, which Obsidian keeps inside your vault.

## Commands

- Open mini graph
- Toggle 2D/3D
- Toggle depth
- Pin/unpin

## Development

```bash
npm install
npm run dev        # watch build to main.js
npm run build      # typecheck + production build
npm test           # vitest: graph building, layout and backlinks
npm run test:drag  # drag gestures in headless Chromium
npm run link -- "/path/to/vault"   # symlink main.js, manifest.json, styles.css into the vault
```

`src/graph.ts` and `src/layout.ts` are pure and have no Obsidian imports. `src/renderer.ts` is the canvas renderer and interaction layer. `src/view.ts`, `src/settings.ts` and `src/main.ts` are the Obsidian plumbing.

### Visual harness

`dev/harness.html` mounts the same graph, layout and renderer modules on a fake vault, so you can check the visuals without Obsidian:

```bash
npm run harness      # bundles dev/harness.ts
# open dev/harness.html in a browser (query: ?mode=3d&depth=2&lay=ring&theme=light&labels=1&center=Obsidian.md)
npm run screenshot   # headless Chromium screenshots into dev/shots (CHROMIUM=/path overrides /usr/bin/chromium)
```

## Releasing

1. Make sure `npm run build` and `npm test` pass.
2. `npm version patch` (or `minor` / `major`). This bumps `package.json`, then `version-bump.mjs` copies the version into `manifest.json` and `versions.json`, and npm commits and tags it. The tag has no `v` prefix, as Obsidian requires.
3. `git push --follow-tags`. The `Release` workflow checks the tag matches `manifest.json`, builds, and publishes a GitHub release with `main.js`, `manifest.json` and `styles.css` attached.

To list the plugin in the community directory, open a PR to [obsidianmd/obsidian-releases](https://github.com/obsidianmd/obsidian-releases) adding this entry to the end of `community-plugins.json`:

```json
{
  "id": "mini-graph",
  "name": "Mini Graph",
  "author": "Konstantin Y. Rybakov",
  "description": "A small local graph of the active note in the sidebar: its links, backlinks and optionally the second hop, in 2D or 3D.",
  "repo": "viocost/obsidian-minigraph"
}
```

After it is merged, new versions only need a new release; no further PR is required.
