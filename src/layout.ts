import type { Rel } from "./graph";

export type Lay = "split" | "ring";
export type Vec3 = [number, number, number];

export interface LayoutInput {
	id: string;
	lvl: number;
	rel: Rel;
	par?: string;
}

export interface Target {
	ang: number;
	r: number;
	t2: [number, number];
	t3: Vec3;
}

export interface Pos {
	x: number;
	y: number;
	X: number;
	Y: number;
	Z: number;
}

function basis(d: Vec3): [Vec3, Vec3] {
	const a: Vec3 = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
	let u: Vec3 = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
	const l = Math.hypot(...u);
	u = u.map((x) => x / l) as Vec3;
	const v: Vec3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
	return [u, v];
}

export function cap(d: Vec3, n: number, i: number, max: number): Vec3 {
	const [u, v] = basis(d);
	const th = max * Math.sqrt((i + 0.5) / n);
	const ph = i * 2.39996;
	return [0, 1, 2].map((k) => d[k] * Math.cos(th) + (u[k] * Math.cos(ph) + v[k] * Math.sin(ph)) * Math.sin(th)) as Vec3;
}

/** Up to this many orphans are drawn with their names. */
export const MAX_NAMED_ORPHANS = 12;

const DIR: Record<string, Vec3> = { out: [1, 0, 0], back: [-1, 0, 0], mutual: [0, -1, 0] };

export function computeLayout(nodes: Iterable<LayoutInput>, depth: 1 | 2, lay: Lay): Map<string, Target> {
	const all = [...nodes].sort((a, b) => a.lvl - b.lvl || a.id.localeCompare(b.id));
	const T = new Map<string, Target>();
	for (const n of all) T.set(n.id, { ang: 0, r: 0, t2: [0, 0], t3: [0, 0, 0] });
	const t = (n: LayoutInput) => T.get(n.id)!;

	const l1 = all.filter((n) => n.lvl === 1).sort((a, b) => a.id.localeCompare(b.id));
	const r1 = depth === 2 ? 0.48 : 0.72;
	const spread = (arr: LayoutInput[], a0: number, a1: number) =>
		arr.forEach((x, i) => {
			t(x).ang = ((a0 + ((i + 0.5) / arr.length) * (a1 - a0)) * Math.PI) / 180;
			t(x).r = r1 + (arr.length > 6 ? (i % 2 ? 0.08 : -0.06) : 0);
		});

	if (lay === "split") {
		const out = l1.filter((n) => n.rel === "out");
		const back = l1.filter((n) => n.rel === "back");
		const mut = l1.filter((n) => n.rel === "mutual");
		spread(out, -62, 62);
		spread(back, 118, 242);
		spread(mut.filter((_, i) => i % 2 === 0), -122, -58);
		spread(mut.filter((_, i) => i % 2 === 1), 58, 122);
	} else spread(l1, -90, 270);

	const grp: Record<string, LayoutInput[]> = {};
	for (const n of l1) (grp[lay === "split" ? n.rel : "all"] ??= []).push(n);
	for (const k in grp) {
		const arr = grp[k];
		arr.forEach((n, i) => {
			const d = k === "all" ? cap([0, 0, 1], arr.length, i, Math.PI * 0.95) : cap(DIR[k], arr.length, i, Math.min(1.25, 0.3 + 0.13 * arr.length));
			t(n).t3 = d.map((x) => x * (depth === 2 ? 0.55 : 0.8)) as Vec3;
		});
	}

	const kids: Record<string, LayoutInput[]> = {};
	for (const n of all) if (n.lvl === 2 && n.par && T.has(n.par)) (kids[n.par] ??= []).push(n);
	for (const p in kids) {
		const arr = kids[p];
		const par = T.get(p)!;
		const k = arr.length;
		const step = Math.min(0.3, 1.2 / k);
		const len = Math.hypot(...par.t3) || 1;
		const pd = par.t3.map((x) => x / len) as Vec3;
		arr.forEach((n, i) => {
			t(n).ang = par.ang + (i - (k - 1) / 2) * step;
			t(n).r = 0.93 + (k > 3 ? (i % 2 ? 0.06 : -0.04) : 0);
			t(n).t3 = cap(pd, k, i, Math.min(0.7, 0.18 + 0.09 * k)).map((x) => x * 1.02) as Vec3;
		});
	}

	// Orphans have no parent to sit next to: they form an outer ring (2D) or shell (3D).
	const orphans = all.filter((n) => n.rel === "orphan");
	orphans.forEach((n, i) => {
		if (orphans.length > MAX_NAMED_ORPHANS) t(n).ang = ((i + 0.5) / orphans.length) * 2 * Math.PI - Math.PI / 2;
		else {
			// Few enough to be named: keep to the top and bottom, clear of the names at the sides.
			const top = Math.ceil(orphans.length / 2);
			const [k, count, from] = i < top ? [i, top, -150] : [i - top, orphans.length - top, 30];
			t(n).ang = ((from + ((k + 0.5) / count) * 120) * Math.PI) / 180;
		}
		t(n).r = 1.16 + (orphans.length > 20 ? (i % 2 ? 0.07 : -0.07) : 0);
		t(n).t3 = cap([0, 0, 1], orphans.length, i, Math.PI * 0.95).map((x) => x * 1.15) as Vec3;
	});

	for (const n of all) {
		const tn = t(n);
		if (n.lvl === 0) {
			tn.t2 = [0, 0];
			tn.t3 = [0, 0, 0];
		} else tn.t2 = [Math.cos(tn.ang) * tn.r, Math.sin(tn.ang) * tn.r];
	}

	const md = depth === 2 ? 0.13 : 0.17;
	for (let it = 0; it < 40; it++)
		for (let i = 0; i < all.length; i++)
			for (let j = i + 1; j < all.length; j++) {
				const a = all[i];
				const b = all[j];
				const ta = t(a);
				const tb = t(b);
				const dx = tb.t2[0] - ta.t2[0];
				const dy = tb.t2[1] - ta.t2[1];
				const d = Math.hypot(dx, dy) || 0.001;
				if (d < md) {
					const m = (md - d) / 2;
					const ux = (dx / d) * m;
					const uy = (dy / d) * m;
					if (a.lvl) ta.t2 = [ta.t2[0] - ux, ta.t2[1] - uy];
					if (b.lvl) tb.t2 = [tb.t2[0] + ux, tb.t2[1] + uy];
				}
			}

	return T;
}

export function seedPositions(nodes: Iterable<LayoutInput>, P: Map<string, Pos>, center: string): void {
	const list = [...nodes];
	const origin = P.get(center);
	for (const n of list) {
		if (P.has(n.id)) continue;
		const src = (n.par && P.get(n.par)) || origin || { x: 0, y: 0, X: 0, Y: 0, Z: 0 };
		P.set(n.id, { ...src });
	}
	const ids = new Set(list.map((n) => n.id));
	for (const id of [...P.keys()]) if (!ids.has(id)) P.delete(id);
}

export function stepPositions(T: Map<string, Target>, P: Map<string, Pos>, k: number): number {
	let moved = 0;
	for (const [id, t] of T) {
		const p = P.get(id);
		if (!p) continue;
		const dx = (t.t2[0] - p.x) * k;
		const dy = (t.t2[1] - p.y) * k;
		const dX = (t.t3[0] - p.X) * k;
		const dY = (t.t3[1] - p.Y) * k;
		const dZ = (t.t3[2] - p.Z) * k;
		p.x += dx;
		p.y += dy;
		p.X += dX;
		p.Y += dY;
		p.Z += dZ;
		moved = Math.max(moved, Math.abs(dx), Math.abs(dy), Math.abs(dX), Math.abs(dY), Math.abs(dZ));
	}
	return moved;
}
