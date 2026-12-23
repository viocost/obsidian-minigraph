import { DEFAULT_FILTERS, LinkIndex, buildGraph, makeDailyMatcher, type Filters } from "../src/graph";
import { GraphRenderer, type Mode } from "../src/renderer";
import { listResizer } from "../src/resize";
import type { Lay } from "../src/layout";
import { exists, notes, resolved, unresolved } from "./fake-vault";

const q = new URLSearchParams(location.search);
if (q.get("theme") === "light") document.body.className = "theme-light";
const index = new LinkIndex(resolved, unresolved);
const isDaily = makeDailyMatcher("", "^\\d{4}-\\d{2}-\\d{2}$");
const filters: Filters = { ...DEFAULT_FILTERS, attachments: q.get("attachments") === "1", labels: q.get("labels") === "1" };
let center = q.get("center") ?? "Projects/Mini Graph.md";

const host = document.getElementById("graph")!;
const r = new GraphRenderer(
	host,
	{
		onOpen: (n) => {
			if (n.exists) go(n.id);
		},
		onHover: (n) => (document.getElementById("status")!.textContent = n ? n.id : ""),
		onDropLink: (source, target) => (document.getElementById("status")!.textContent = `dropped [[${source.label}]] on ${target ? target.id : "empty space (new note)"}`),
	},
	{
		mode: (q.get("mode") as Mode) ?? "2d",
		depth: q.get("depth") === "2" ? 2 : 1,
		lay: (q.get("lay") as Lay) ?? "split",
		labels: filters.labels,
		spin: q.get("spin") === "1",
	},
);

function go(id: string) {
	center = id;
	r.setGraph(buildGraph(index, { center, depth: r.S.depth, filters, maxL1: 40, maxL2: 45, isDaily, exists, orphansFrom: q.get("orphans") === "1" ? notes : undefined }));
	const g = r.graph!;
	const list = document.getElementById("list")!;
	list.replaceChildren();
	for (const [title, items] of [["Outgoing links", g.outgoing], ["Backlinks", g.backlinks]] as const) {
		const h = document.createElement("div");
		h.className = "mg-list-title";
		h.textContent = `${title} (${items.length})`;
		list.append(h);
		for (const it of items) {
			const row = document.createElement("div");
			row.className = "mg-row";
			row.innerHTML = `<span class="mg-dot mg-dot-${it.exists ? it.rel : "unresolved"}"></span><span class="mg-row-name"></span><span class="mg-row-folder"></span>`;
			row.children[1].textContent = it.label;
			row.children[2].textContent = it.folder;
			row.onmouseenter = () => r.setListHover(it.id);
			row.onmouseleave = () => r.setListHover(null);
			row.onclick = () => it.exists && go(it.id);
			list.append(row);
		}
	}
}

for (const b of document.querySelectorAll<HTMLButtonElement>("[data-act]")) {
	b.onclick = () => {
		const a = b.dataset.act!;
		if (a === "mode") r.S.mode = r.S.mode === "2d" ? "3d" : "2d";
		if (a === "depth") r.S.depth = r.S.depth === 1 ? 2 : 1;
		if (a === "lay") r.S.lay = r.S.lay === "split" ? "ring" : "split";
		if (a === "spin") r.S.spin = !r.S.spin;
		if (a === "theme") {
			document.body.classList.toggle("theme-light");
			r.refreshColors();
		}
		go(center);
	};
}

listResizer(document.querySelector<HTMLElement>(".pane")!, host, document.getElementById("handle")!, document.getElementById("list")!, () => {});
go(center);
const hover = q.get("hover");
if (hover) r.setListHover(hover);
(window as unknown as { mg: GraphRenderer }).mg = r;
