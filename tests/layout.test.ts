import { describe, expect, it } from "vitest";
import { cap, computeLayout, seedPositions, stepPositions, type LayoutInput, type Pos } from "../src/layout";

const nodes: LayoutInput[] = [
	{ id: "c", lvl: 0, rel: "center" },
	{ id: "o1", lvl: 1, rel: "out" },
	{ id: "o2", lvl: 1, rel: "out" },
	{ id: "b1", lvl: 1, rel: "back" },
	{ id: "m1", lvl: 1, rel: "mutual" },
	{ id: "m2", lvl: 1, rel: "mutual" },
	{ id: "f1", lvl: 2, rel: "far", par: "o1" },
	{ id: "f2", lvl: 2, rel: "far", par: "o1" },
];

const deg = (rad: number) => (((rad * 180) / Math.PI) % 360 + 360) % 360;

describe("computeLayout", () => {
	it("puts the centre at the origin", () => {
		const T = computeLayout(nodes, 2, "split");
		expect(T.get("c")!.t2).toEqual([0, 0]);
		expect(T.get("c")!.t3).toEqual([0, 0, 0]);
	});

	it("splits outgoing right, backlinks left, mutual top and bottom", () => {
		const T = computeLayout(nodes, 1, "split");
		expect(T.get("o1")!.t2[0]).toBeGreaterThan(0);
		expect(T.get("o2")!.t2[0]).toBeGreaterThan(0);
		expect(T.get("b1")!.t2[0]).toBeLessThan(0);
		expect(deg(T.get("m1")!.ang)).toBeCloseTo(270, 5);
		expect(deg(T.get("m2")!.ang)).toBeCloseTo(90, 5);
		expect(T.get("o1")!.t3[0]).toBeGreaterThan(0);
		expect(T.get("b1")!.t3[0]).toBeLessThan(0);
	});

	it("uses radius 0.72 at depth 1 and 0.48 at depth 2", () => {
		expect(computeLayout(nodes, 1, "split").get("b1")!.r).toBeCloseTo(0.72);
		expect(computeLayout(nodes, 2, "split").get("b1")!.r).toBeCloseTo(0.48);
	});

	it("spreads the ring evenly from the top", () => {
		const T = computeLayout(nodes.filter((n) => n.lvl < 2), 1, "ring");
		const angles = ["b1", "m1", "m2", "o1", "o2"].map((id) => T.get(id)!.ang);
		const gaps = angles.slice(1).map((a, i) => a - angles[i]);
		for (const g of gaps) expect(g).toBeCloseTo((2 * Math.PI) / 5, 5);
	});

	it("places second-degree nodes beyond and around their parent", () => {
		const T = computeLayout(nodes, 2, "split");
		const p = T.get("o1")!;
		for (const id of ["f1", "f2"]) {
			const t = T.get(id)!;
			expect(Math.abs(t.ang - p.ang)).toBeLessThan(0.31);
			expect(Math.hypot(...t.t3)).toBeGreaterThan(Math.hypot(...p.t3));
		}
	});

	it("keeps nodes apart", () => {
		const many: LayoutInput[] = [{ id: "c", lvl: 0, rel: "center" }];
		for (let i = 0; i < 30; i++) many.push({ id: `n${i}`, lvl: 1, rel: "out" });
		const T = computeLayout(many, 1, "split");
		const pts = [...T.values()].map((t) => t.t2);
		let min = Infinity;
		for (let i = 0; i < pts.length; i++)
			for (let j = i + 1; j < pts.length; j++) min = Math.min(min, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
		expect(min).toBeGreaterThan(0.1);
	});

	it("is deterministic", () => {
		const a = computeLayout(nodes, 2, "split");
		const b = computeLayout([...nodes].reverse(), 2, "split");
		for (const [id, t] of a) expect(b.get(id)!.t2).toEqual(t.t2);
	});
});

describe("cap", () => {
	it("returns unit vectors around the axis", () => {
		for (let i = 0; i < 5; i++) {
			const v = cap([1, 0, 0], 5, i, 0.8);
			expect(Math.hypot(...v)).toBeCloseTo(1, 6);
			expect(v[0]).toBeGreaterThan(Math.cos(0.8) - 1e-9);
		}
	});
});

describe("positions", () => {
	it("seeds new nodes at the parent, else the centre, and drops stale ones", () => {
		const P = new Map<string, Pos>([
			["c", { x: 0.5, y: 0.5, X: 0, Y: 0, Z: 0 }],
			["gone", { x: 1, y: 1, X: 1, Y: 1, Z: 1 }],
		]);
		seedPositions(nodes, P, "c");
		expect(P.get("o1")).toEqual(P.get("c"));
		expect(P.get("o1")).not.toBe(P.get("c"));
		expect(P.has("gone")).toBe(false);
	});

	it("eases towards targets and settles", () => {
		const T = computeLayout(nodes, 1, "split");
		const P = new Map<string, Pos>();
		seedPositions(nodes, P, "c");
		let moved = stepPositions(T, P, 0.13);
		expect(moved).toBeGreaterThan(0);
		for (let i = 0; i < 200; i++) moved = stepPositions(T, P, 0.13);
		expect(moved).toBeLessThan(1e-6);
		expect(stepPositions(T, P, 1)).toBeLessThan(1e-6);
	});
});

describe("orphan ring", () => {
	it("places orphans outside the linked notes, apart from each other", () => {
		const nodes = [
			{ id: "C", lvl: 0, rel: "center" as const },
			{ id: "A", lvl: 1, rel: "out" as const },
			...Array.from({ length: 45 }, (_, i) => ({ id: `o${i}`, lvl: 2, rel: "orphan" as const })),
		];
		const T = computeLayout(nodes, 1, "split");
		const pts = nodes.slice(2).map((n) => T.get(n.id)!.t2);
		for (const p of pts) expect(Math.hypot(...p)).toBeGreaterThan(0.95);
		for (let i = 0; i < pts.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])).toBeGreaterThan(0.1);
	});
});
