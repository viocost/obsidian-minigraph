import type { LinkMap } from "../src/graph";

const spec: Record<string, string[]> = {
	"Projects/Mini Graph.md": ["Obsidian.md", "Canvas rendering.md", "Ideas/Local graph.md", "Projects/Roadmap.md", "Typescript.md", "Design/Mockup.png", "2026-12-05.md", "Sketches", "Hand-rolled 3D"],
	"Obsidian.md": ["Projects/Mini Graph.md", "Plugins.md", "Markdown.md", "Vaults.md"],
	"Canvas rendering.md": ["Typescript.md", "Hand-rolled 3D", "requestAnimationFrame.md"],
	"Ideas/Local graph.md": ["Projects/Mini Graph.md", "Obsidian.md", "Graph theory.md"],
	"Projects/Roadmap.md": ["Projects/Mini Graph.md", "Projects/Rubato.md", "Projects/Score capture.md"],
	"Typescript.md": ["Javascript.md", "esbuild.md"],
	"2026-12-05.md": ["Projects/Mini Graph.md", "Projects/Rubato.md"],
	"Inbox.md": ["Projects/Mini Graph.md", "Obsidian.md", "Reading list.md"],
	"Weekly review.md": ["Projects/Mini Graph.md", "Projects/Roadmap.md", "2026-12-05.md"],
	"Reading list.md": ["Graph theory.md", "Ideas/Local graph.md"],
	"Plugins.md": ["Obsidian.md", "Dataview.md"],
	"Projects/Rubato.md": ["Projects/Score capture.md"],
	"Projects/Score capture.md": [],
	"Graph theory.md": ["Ideas/Force layouts.md"],
	"Ideas/Force layouts.md": ["Graph theory.md"],
	"Markdown.md": [],
	"Vaults.md": [],
	"Javascript.md": [],
	"esbuild.md": [],
	"requestAnimationFrame.md": [],
	"Dataview.md": [],
	"Design/Mockup.png": [],
};

const files = new Set(Object.keys(spec));
export const resolved: LinkMap = {};
export const unresolved: LinkMap = {};
for (const [src, targets] of Object.entries(spec)) {
	if (src.endsWith(".png")) continue;
	resolved[src] = {};
	unresolved[src] = {};
	for (const t of targets) (files.has(t) ? resolved : unresolved)[src][t] = 1;
}
export const exists = (id: string) => files.has(id);
