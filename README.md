# Mini Graph

A small local graph for Obsidian's sidebar. It shows the active note in the centre and the notes it is directly connected to: outgoing links, backlinks, and notes linked both ways. Optionally it adds a second hop.

## Features

- **Split** layout puts outgoing links on the right and backlinks on the left, with two-way links above and below. **Ring** spreads all neighbours evenly.
- **2D or 3D.** The 3D view is a hand-drawn projection on a plain canvas and can spin slowly.
- **Depth 1 or 2.** Second-degree notes are placed next to the neighbour that introduced them.
- Hover a node to highlight its links and see its folder, link counts and how it relates to the centre. Hold Ctrl/Cmd for Page Preview.
- Click a node to open it. Ctrl/Cmd-click or middle-click opens it in a new tab. Right-click opens the usual file menu. Clicking a note that doesn't exist yet creates it.
- Drag to pan (2D) or orbit (3D). Right-drag or Shift-drag pans in both. Right-click without dragging opens the file menu. Scroll to zoom toward the cursor, with inertia. Double-click empty space to reset the view.
- **Follow** mode re-centres on whatever note you open. **Pin** keeps the current centre. Back and forward buttons step through the centres you visited.
- Filters: Outgoing, Backlinks, Unresolved, Daily notes, Attachments, Links between neighbours, All labels.
- Below the graph, text lists of outgoing links and backlinks. These list every link, even when a hub note has more neighbours than the graph draws.
- Colours come from the theme (`--color-purple`, `--color-cyan`, `--color-orange`, `--text-*`), so light themes and custom themes work.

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
npm test           # vitest: graph building and layout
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
