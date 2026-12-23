import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, LinkIndex, buildGraph, makeDailyMatcher, type BuildOptions, type Filters, type LinkMap } from "../src/graph";

const links = (spec: Record<string, string[]>): LinkMap =>
	Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, Object.fromEntries(v.map((t) => [t, 1]))]));

const resolved = links({
	"C.md": ["Out.md", "Mut.md", "img.png", "2024-01-05.md"],
	"Out.md": ["Far1.md"],
	"Back.md": ["C.md", "Out.md"],
	"Mut.md": ["C.md", "Far2.md"],
	"Far1.md": [],
	"Far2.md": ["Mut.md"],
	"2024-01-05.md": [],
	"Lonely.md": [],
});
const unresolved = links({ "C.md": ["Ghost"], "Out.md": ["Ghost"] });
const index = new LinkIndex(resolved, unresolved);

const opts = (o: Partial<BuildOptions> & { f?: Partial<Filters> } = {}): BuildOptions => ({
	center: "C.md",
	depth: 1,
	maxL1: 40,
	maxL2: 45,
	isDaily: makeDailyMatcher("", "^\\d{4}-\\d{2}-\\d{2}$"),
	...o,
	filters: { ...DEFAULT_FILTERS, ...o.f },
});

describe("buildGraph", () => {
	it("classifies relations", () => {
		const g = buildGraph(index, opts());
		const rel = Object.fromEntries([...g.nodes.values()].map((n) => [n.id, n.rel]));
		expect(rel).toEqual({
			"C.md": "center",
			"Out.md": "out",
			"Mut.md": "mutual",
			"Back.md": "back",
			"2024-01-05.md": "out",
			Ghost: "out",
		});
		expect(g.nodes.get("Ghost")!.exists).toBe(false);
		expect(g.nodes.get("Out.md")!.label).toBe("Out");
	});

	it("dedupes a mutual pair into one edge with both=true", () => {
		const g = buildGraph(index, opts());
		const mut = g.edges.filter((e) => [e.a, e.b].includes("Mut.md") && [e.a, e.b].includes("C.md"));
		expect(mut).toHaveLength(1);
		expect(mut[0]).toMatchObject({ both: true, kind: "mutual" });
		const back = g.edges.find((e) => e.a === "Back.md" && e.b === "C.md");
		expect(back).toMatchObject({ kind: "back", both: false });
	});

	it("keeps same-level side edges only with the neighbours filter", () => {
		const side = (f: Partial<Filters>) => buildGraph(index, opts({ f })).edges.filter((e) => e.kind === "side");
		expect(side({ side: true }).map((e) => `${e.a}>${e.b}`).sort()).toEqual(["Back.md>Out.md", "Out.md>Ghost"]);
		expect(side({ side: false })).toHaveLength(0);
	});

	it("applies filters", () => {
		const ids = (f: Partial<Filters>) => [...buildGraph(index, opts({ f })).nodes.keys()].sort();
		expect(ids({ out: false })).toEqual(["Back.md", "C.md", "Mut.md"]);
		expect(ids({ back: false })).not.toContain("Back.md");
		expect(ids({ out: false, back: false })).toEqual(["C.md"]);
		expect(ids({ unresolved: false })).not.toContain("Ghost");
		expect(ids({ daily: false })).not.toContain("2024-01-05.md");
		expect(ids({})).not.toContain("img.png");
		expect(ids({ attachments: true })).toContain("img.png");
	});

	it("lists every neighbour regardless of direction toggles and cap", () => {
		const g = buildGraph(index, opts({ maxL1: 1, f: { back: false } }));
		expect(g.outgoing.map((i) => i.id)).toEqual(["2024-01-05.md", "Ghost", "Mut.md", "Out.md"]);
		expect(g.backlinks.map((i) => i.id)).toEqual(["Back.md", "Mut.md"]);
	});

	it("adds depth-2 nodes with their introducing parent", () => {
		const g = buildGraph(index, opts({ depth: 2 }));
		const far = [...g.nodes.values()].filter((n) => n.lvl === 2);
		expect(far.map((n) => [n.id, n.par, n.rel])).toEqual([
			["Far2.md", "Mut.md", "far"],
			["Far1.md", "Out.md", "far"],
		]);
		expect(g.edges.some((e) => e.a === "Out.md" && e.b === "Far1.md")).toBe(true);
		const mf = g.edges.filter((e) => [e.a, e.b].sort().join() === "Far2.md,Mut.md");
		expect(mf).toHaveLength(1);
		expect(mf[0].both).toBe(true);
		expect(mf[0].kind).toBe("side");
	});

	it("caps neighbours by name and reports the rest", () => {
		const many: Record<string, string[]> = { "Hub.md": [] };
		for (let i = 0; i < 50; i++) {
			const id = `N${String(i).padStart(2, "0")}.md`;
			many["Hub.md"].push(id);
			many[id] = [`F${i}.md`, `F${i}b.md`];
		}
		const idx = new LinkIndex(links(many), {});
		const g = buildGraph(idx, opts({ center: "Hub.md", depth: 2 }));
		const l1 = [...g.nodes.values()].filter((n) => n.lvl === 1).map((n) => n.id);
		expect(l1).toHaveLength(40);
		expect(l1[0]).toBe("N00.md");
		expect(l1[39]).toBe("N39.md");
		expect(g.hiddenL1).toBe(10);
		expect([...g.nodes.values()].filter((n) => n.lvl === 2)).toHaveLength(45);
		expect(g.hiddenL2).toBe(35);
		expect(g.outgoing).toHaveLength(50);
	});

	it("computes degree as distinct neighbours", () => {
		expect(index.degree("Out.md")).toBe(4);
		expect(index.degree("Lonely.md")).toBe(0);
	});
});

describe("makeDailyMatcher", () => {
	it("uses the folder when given, else the name pattern", () => {
		const byFolder = makeDailyMatcher("Journal/", "^\\d{4}");
		expect(byFolder("Journal/anything.md")).toBe(true);
		expect(byFolder("2024-01-01.md")).toBe(false);
		const byName = makeDailyMatcher("", "^\\d{4}-\\d{2}-\\d{2}$");
		expect(byName("x/2024-01-01.md")).toBe(true);
		expect(byName("2024-01-01 notes.md")).toBe(false);
		expect(byName("2024-01-01.png")).toBe(false);
		expect(makeDailyMatcher("", "(")("2024.md")).toBe(false);
	});
});

describe("orphans", () => {
	const res = links({ "C.md": ["A.md"], "A.md": [], "Alone.md": [], "Pic.md": ["img.png"], "Self.md": ["Self.md"], "Broken.md": [], "2024-01-05.md": [] });
	const idx = new LinkIndex(res, links({ "Broken.md": ["Ghost"] }));
	const notes = Object.keys(res);
	const build = (o: Parameters<typeof opts>[0] = {}) => buildGraph(idx, opts({ orphansFrom: notes, ...o }));

	it("are off unless asked for", () => {
		const g = buildGraph(idx, opts());
		expect(g.orphans).toBeNull();
		expect([...g.nodes.keys()]).toEqual(["C.md", "A.md"]);
	});

	it("are notes without links to or from other existing notes", () => {
		const g = build();
		expect(g.orphans!.map((n) => n.id)).toEqual(["2024-01-05.md", "Alone.md", "Broken.md", "Pic.md", "Self.md"]);
		expect(g.nodes.get("Alone.md")).toMatchObject({ rel: "orphan", lvl: 2 });
	});

	it("respect the daily notes filter", () => {
		expect(build({ f: { daily: false } }).orphans!.map((n) => n.id)).not.toContain("2024-01-05.md");
	});

	it("are capped in the graph but all listed", () => {
		const g = build({ maxL2: 2 });
		expect(g.orphans).toHaveLength(5);
		expect(g.hiddenOrphans).toBe(3);
	});

	it("keep the centre a centre when it is an orphan itself", () => {
		const g = build({ center: "Alone.md" });
		expect(g.nodes.get("Alone.md")!.rel).toBe("center");
		expect(g.orphans!.map((n) => n.id)).toContain("Alone.md");
	});
});
