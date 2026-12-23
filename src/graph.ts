export type Rel = "center" | "out" | "back" | "mutual" | "far" | "orphan";
export type EdgeKind = "out" | "back" | "mutual" | "side";
export type LinkMap = Record<string, Record<string, number>>;

export interface Filters {
	out: boolean;
	back: boolean;
	unresolved: boolean;
	daily: boolean;
	attachments: boolean;
	side: boolean;
	labels: boolean;
}

export const DEFAULT_FILTERS: Filters = {
	out: true,
	back: true,
	unresolved: true,
	daily: true,
	attachments: false,
	side: true,
	labels: false,
};

export interface GNode {
	id: string;
	label: string;
	folder: string;
	lvl: 0 | 1 | 2;
	rel: Rel;
	par?: string;
	exists: boolean;
	deg: number;
	inCount: number;
	outCount: number;
}

export interface GEdge {
	a: string;
	b: string;
	kind: EdgeKind;
	both: boolean;
}

export interface ListItem {
	id: string;
	label: string;
	folder: string;
	rel: Rel;
	exists: boolean;
}

export interface Graph {
	center: string;
	nodes: Map<string, GNode>;
	edges: GEdge[];
	hiddenL1: number;
	hiddenL2: number;
	hiddenOrphans: number;
	outgoing: ListItem[];
	backlinks: ListItem[];
	/** Every orphan in the vault, or null when they are not shown. */
	orphans: ListItem[] | null;
}

export interface BuildOptions {
	center: string;
	depth: 1 | 2;
	filters: Filters;
	maxL1: number;
	maxL2: number;
	isDaily?: (id: string) => boolean;
	exists?: (id: string) => boolean;
	/** All notes in the vault; when given, the ones without links to other notes are added as orphans. */
	orphansFrom?: string[];
}

const keys = (m: Record<string, number> | undefined): string[] => (m ? Object.keys(m) : []);

export class LinkIndex {
	private backIndex = new Map<string, Set<string>>();
	private known = new Set<string>();
	private degCache = new Map<string, number>();

	constructor(private resolved: LinkMap, private unresolved: LinkMap) {
		for (const src in resolved) {
			this.known.add(src);
			for (const dst in resolved[src]) {
				this.known.add(dst);
				this.addBack(dst, src);
			}
		}
		for (const src in unresolved) {
			for (const dst in unresolved[src]) this.addBack(dst, src);
		}
	}

	private addBack(dst: string, src: string) {
		let s = this.backIndex.get(dst);
		if (!s) this.backIndex.set(dst, (s = new Set()));
		s.add(src);
	}

	exists(id: string): boolean {
		return this.known.has(id);
	}

	outsResolved(id: string): string[] {
		return keys(this.resolved[id]).filter((t) => t !== id);
	}

	outsUnresolved(id: string): string[] {
		return keys(this.unresolved[id]).filter((t) => t !== id);
	}

	outs(id: string): string[] {
		return [...this.outsResolved(id), ...this.outsUnresolved(id)];
	}

	backs(id: string): string[] {
		const s = this.backIndex.get(id);
		return s ? [...s].filter((t) => t !== id) : [];
	}

	/** No links to or from another note. Links to attachments and to notes that don't exist don't count. */
	isOrphan(id: string): boolean {
		for (const dst in this.resolved[id]) if (dst !== id && !isAttachmentPath(dst)) return false;
		for (const src of this.backIndex.get(id) ?? []) if (src !== id) return false;
		return true;
	}

	degree(id: string): number {
		let d = this.degCache.get(id);
		if (d === undefined) {
			d = new Set([...this.outs(id), ...this.backs(id)]).size;
			this.degCache.set(id, d);
		}
		return d;
	}
}

export function basename(id: string): string {
	const name = id.slice(id.lastIndexOf("/") + 1);
	return name.toLowerCase().endsWith(".md") ? name.slice(0, -3) : name;
}

export function folderOf(id: string): string {
	const i = id.lastIndexOf("/");
	return i < 0 ? "" : id.slice(0, i);
}

export function isAttachmentPath(id: string): boolean {
	const name = id.slice(id.lastIndexOf("/") + 1);
	const dot = name.lastIndexOf(".");
	return dot > 0 && name.slice(dot + 1).toLowerCase() !== "md";
}

export function makeDailyMatcher(folder: string, pattern: string): (id: string) => boolean {
	const dir = folder.replace(/^\/+|\/+$/g, "");
	let re: RegExp | null = null;
	try {
		re = pattern ? new RegExp(pattern) : null;
	} catch {
		re = null;
	}
	return (id) => {
		if (isAttachmentPath(id)) return false;
		if (dir) return id.startsWith(dir + "/");
		return re ? re.test(basename(id)) : false;
	};
}

const byName = (a: string, b: string) => basename(a).localeCompare(basename(b)) || a.localeCompare(b);

export function buildGraph(index: LinkIndex, o: BuildOptions): Graph {
	const f = o.filters;
	const c = o.center;
	const exists = o.exists ?? ((id: string) => index.exists(id));
	const isDaily = o.isDaily ?? (() => false);

	const visible = (id: string) => {
		if (!exists(id)) return f.unresolved;
		if (isAttachmentPath(id) && !f.attachments) return false;
		if (isDaily(id) && !f.daily) return false;
		return true;
	};

	const mk = (id: string, lvl: 0 | 1 | 2, rel: Rel, par?: string): GNode => ({
		id,
		label: basename(id),
		folder: folderOf(id),
		lvl,
		rel,
		par,
		exists: exists(id),
		deg: index.degree(id),
		inCount: index.backs(id).length,
		outCount: index.outs(id).length,
	});
	const item = (n: GNode): ListItem => ({ id: n.id, label: n.label, folder: n.folder, rel: n.rel, exists: n.exists });

	const nodes = new Map<string, GNode>();
	nodes.set(c, mk(c, 0, "center"));

	const outSet = new Set(index.outs(c));
	const backSet = new Set(index.backs(c));
	const candidates = [...new Set([...outSet, ...backSet])].filter((id) => id !== c && visible(id)).sort(byName);
	const l1All = candidates.map((id) => mk(id, 1, outSet.has(id) && backSet.has(id) ? "mutual" : outSet.has(id) ? "out" : "back"));

	const outgoing = l1All.filter((n) => n.rel !== "back").map(item);
	const backlinks = l1All.filter((n) => n.rel !== "out").map(item);

	const shown = l1All.filter((n) => (n.rel === "out" ? f.out : n.rel === "back" ? f.back : f.out || f.back));
	const l1 = shown.slice(0, Math.max(0, o.maxL1));
	for (const n of l1) nodes.set(n.id, n);
	const hiddenL1 = shown.length - l1.length;

	let hiddenL2 = 0;
	if (o.depth === 2) {
		const skipped = new Set<string>();
		let count = 0;
		const parents = [...l1].sort((a, b) => a.id.localeCompare(b.id));
		for (const p of parents) {
			const nb = [...new Set([...index.outs(p.id), ...index.backs(p.id)])].sort((a, b) => a.localeCompare(b));
			for (const id of nb) {
				if (nodes.has(id) || skipped.has(id) || !visible(id)) continue;
				if (count >= o.maxL2) {
					skipped.add(id);
					continue;
				}
				nodes.set(id, mk(id, 2, "far", p.id));
				count++;
			}
		}
		hiddenL2 = skipped.size;
	}

	let orphans: ListItem[] | null = null;
	let hiddenOrphans = 0;
	if (o.orphansFrom) {
		const all = o.orphansFrom.filter((id) => index.isOrphan(id) && visible(id)).sort(byName).map((id) => mk(id, 2, "orphan"));
		orphans = all.map(item);
		const undrawn = all.filter((n) => !nodes.has(n.id));
		const drawn = undrawn.slice(0, Math.max(0, o.maxL2));
		for (const n of drawn) nodes.set(n.id, n);
		hiddenOrphans = undrawn.length - drawn.length;
	}

	const edges: GEdge[] = [];
	const byKey = new Map<string, GEdge>();
	for (const a of nodes.keys()) {
		for (const b of index.outs(a)) {
			if (!nodes.has(b)) continue;
			const rev = byKey.get(b + "\u0000" + a);
			if (rev) {
				rev.both = true;
				continue;
			}
			const key = a + "\u0000" + b;
			if (byKey.has(key)) continue;
			const e: GEdge = { a, b, kind: "side", both: false };
			byKey.set(key, e);
			edges.push(e);
		}
	}
	const kept = edges.filter((e) => {
		const A = nodes.get(e.a)!;
		const B = nodes.get(e.b)!;
		if (e.a === c || e.b === c) {
			e.kind = (e.a === c ? B : A).rel as EdgeKind;
			return true;
		}
		return A.lvl !== B.lvl || f.side;
	});

	return { center: c, nodes, edges: kept, hiddenL1, hiddenL2, hiddenOrphans, outgoing, backlinks, orphans };
}
