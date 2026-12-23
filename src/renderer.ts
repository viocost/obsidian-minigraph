import type { GNode, GEdge, Graph } from "./graph";
import { isAttachmentPath } from "./graph";
import { MAX_NAMED_ORPHANS, computeLayout, seedPositions, stepPositions, type Lay, type Pos, type Target } from "./layout";

export type Mode = "2d" | "3d";

export interface ViewState {
	center: string;
	open: string;
	depth: 1 | 2;
	mode: Mode;
	lay: Lay;
	labels: boolean;
	spin: boolean;
	/** Spin rate in degrees per second. */
	spinSpeed: number;
	zoom: number;
	zv: number;
	zx: number;
	zy: number;
	ox: number;
	oy: number;
	yaw: number;
	pitch: number;
	hover: string | null;
	listHover: string | null;
}

export interface Colors {
	out: string;
	back: string;
	mutual: string;
	far: string;
	orphan: string;
	side: string;
	center: string;
	ring: string;
	text: string;
	muted: string;
	faint: string;
	halo: string;
	unresolved: string;
	accent: string;
	font: string;
}

export interface RendererCallbacks {
	onHover?: (node: GNode | null, ev: MouseEvent | null) => void;
	onOpen?: (node: GNode, ev: MouseEvent, newTab: boolean) => void;
	onContext?: (node: GNode, ev: MouseEvent) => void;
	/** A link dragged from `source` was dropped on `target` (null = empty space) at local (x, y). */
	onDropLink?: (source: GNode, target: GNode | null, x: number, y: number) => void;
}

const FALLBACK: Colors = {
	out: "#a88bfa",
	back: "#4fc1b0",
	mutual: "#f2b566",
	far: "#8d8d8d",
	orphan: "#e879a6",
	side: "#5c5c5c",
	center: "#f4f2ff",
	ring: "#ffffff",
	text: "#ffffff",
	muted: "#cfcfcf",
	faint: "#9d9d9d",
	halo: "#1d1d20",
	unresolved: "#8a8a8a",
	accent: "#8a5cf5",
	font: "Inter,system-ui,sans-serif",
};

const VARS: Record<Exclude<keyof Colors, "font">, string> = {
	out: "--mg-out",
	back: "--mg-back",
	mutual: "--mg-mutual",
	far: "--mg-far",
	orphan: "--mg-orphan",
	side: "--mg-side",
	center: "--mg-center",
	ring: "--mg-ring",
	text: "--mg-text",
	muted: "--mg-muted",
	faint: "--mg-faint",
	halo: "--mg-bg",
	unresolved: "--mg-unresolved",
	accent: "--mg-accent",
};

export function readColors(el: HTMLElement): Colors {
	const probe = el.ownerDocument.createElement("span");
	probe.style.display = "none";
	el.appendChild(probe);
	const out = { ...FALLBACK };
	for (const k in VARS) {
		const key = k as keyof typeof VARS;
		if (!getComputedStyle(el).getPropertyValue(VARS[key]).trim()) continue;
		probe.style.color = "";
		probe.style.color = `var(${VARS[key]})`;
		const c = getComputedStyle(probe).color;
		if (c) out[key] = c;
	}
	probe.remove();
	const ff = getComputedStyle(el).fontFamily;
	if (ff) out.font = ff;
	return out;
}

export function relationText(n: GNode, nodes: Map<string, GNode>): string {
	switch (n.rel) {
		case "center":
			return "Current note";
		case "out":
			return "Linked from this note";
		case "back":
			return "Links to this note (backlink)";
		case "mutual":
			return "Linked both ways";
		case "orphan":
			return "Orphan: no links to other notes";
		default: {
			const p = n.par ? nodes.get(n.par) : undefined;
			return `2 hops, via ${p ? p.label : "?"}`;
		}
	}
}

interface Drawn {
	sx: number;
	sy: number;
	s: number;
	z: number;
}

const prefersReducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export class GraphRenderer {
	readonly canvas: HTMLCanvasElement;
	readonly tooltip: HTMLDivElement;
	readonly S: ViewState;
	graph: Graph | null = null;

	private ctx: CanvasRenderingContext2D;
	private T = new Map<string, Target>();
	private P = new Map<string, Pos>();
	private D = new Map<string, Drawn>();
	private W = 0;
	private H = 0;
	private dpr = 1;
	private raf = 0;
	private lastTick = 0;
	private col: Colors = FALLBACK;
	private ro: ResizeObserver;
	private RM = prefersReducedMotion();
	private mq: MediaQueryList | null = null;
	private pointers = new Map<number, { x: number; y: number }>();
	private down: { x: number; y: number; button: number; moved: boolean; pan: boolean } | null = null;
	private pinch = 0;
	private dragging = false;
	private destroyed = false;
	private downNode: GNode | null = null;
	private linkDrag: { source: GNode; x: number; y: number } | null = null;
	private dropTarget: GNode | null = null;
	private chip: HTMLDivElement;

	constructor(private container: HTMLElement, private cb: RendererCallbacks = {}, init: Partial<ViewState> = {}) {
		this.S = {
			center: "",
			open: "",
			depth: 1,
			mode: "2d",
			lay: "split",
			labels: false,
			spin: false,
			spinSpeed: 5,
			zoom: 1,
			zv: 0,
			zx: 0,
			zy: 0,
			ox: 0,
			oy: 0,
			yaw: 0.5,
			pitch: -0.25,
			hover: null,
			listHover: null,
			...init,
		};
		const doc = container.ownerDocument;
		this.canvas = doc.createElement("canvas");
		this.canvas.className = "mg-canvas";
		this.tooltip = doc.createElement("div");
		this.tooltip.className = "mg-tooltip";
		this.tooltip.style.display = "none";
		this.chip = doc.createElement("div");
		this.chip.className = "mg-drag-chip";
		this.chip.style.display = "none";
		container.append(this.canvas, this.tooltip, this.chip);
		this.ctx = this.canvas.getContext("2d")!;
		this.refreshColors();

		this.ro = new ResizeObserver(() => this.resize());
		this.ro.observe(container);
		if (typeof matchMedia === "function") {
			this.mq = matchMedia("(prefers-reduced-motion: reduce)");
			this.mq.addEventListener("change", this.onMotionPref);
		}

		const c = this.canvas;
		c.addEventListener("wheel", this.onWheel, { passive: false });
		c.addEventListener("pointerdown", this.onPointerDown);
		c.addEventListener("pointermove", this.onPointerMove);
		c.addEventListener("pointerup", this.onPointerUp);
		c.addEventListener("pointercancel", this.onPointerCancel);
		c.addEventListener("pointerleave", this.onPointerLeave);
		c.addEventListener("contextmenu", this.onContextMenu);
		c.addEventListener("dblclick", this.onDblClick);
		c.addEventListener("auxclick", (ev) => ev.button === 1 && ev.preventDefault());
		this.resize();
	}

	get reducedMotion(): boolean {
		return this.RM;
	}

	destroy(): void {
		this.destroyed = true;
		cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.ro.disconnect();
		this.mq?.removeEventListener("change", this.onMotionPref);
		this.canvas.remove();
		this.tooltip.remove();
		this.chip.remove();
	}

	refreshColors(): void {
		this.col = readColors(this.container);
		this.wake();
	}

	setGraph(g: Graph | null): void {
		this.graph = g;
		if (g) this.S.center = g.center;
		if (this.S.hover && !g?.nodes.has(this.S.hover)) this.setHover(null, null);
		this.relayout();
	}

	relayout(): void {
		const g = this.graph;
		if (!g) {
			this.T.clear();
			this.D.clear();
			this.wake();
			return;
		}
		this.T = computeLayout(g.nodes.values(), this.S.depth, this.S.lay);
		seedPositions(g.nodes.values(), this.P, g.center);
		this.wake();
	}

	resetView(): void {
		Object.assign(this.S, { zoom: 1, zv: 0, ox: 0, oy: 0 });
		this.wake();
	}

	setListHover(id: string | null): void {
		this.S.listHover = id;
		this.wake();
	}

	wake(): void {
		if (this.destroyed || this.raf || !this.W || !this.H) return;
		this.raf = requestAnimationFrame(this.frame);
	}

	private onMotionPref = () => {
		this.RM = prefersReducedMotion();
		this.wake();
	};

	private resize() {
		const r = this.container.getBoundingClientRect();
		const dpr = window.devicePixelRatio || 1;
		const W = Math.round(r.width);
		const H = Math.round(r.height);
		if (W === this.W && H === this.H && dpr === this.dpr) return;
		this.W = W;
		this.H = H;
		this.dpr = dpr;
		this.canvas.width = Math.max(1, Math.round(W * dpr));
		this.canvas.height = Math.max(1, Math.round(H * dpr));
		this.canvas.style.width = W + "px";
		this.canvas.style.height = H + "px";
		if (!W || !H) {
			cancelAnimationFrame(this.raf);
			this.raf = 0;
			return;
		}
		this.frame();
	}

	private frame = () => {
		this.raf = 0;
		if (this.destroyed || !this.W || !this.H) return;
		if ((window.devicePixelRatio || 1) !== this.dpr) return this.resize();
		const busy = this.tick();
		this.draw();
		if (busy) this.wake();
	};

	private tick(): boolean {
		const S = this.S;
		const moved = stepPositions(this.T, this.P, this.RM ? 1 : 0.13);
		if (Math.abs(S.zv) > 0.0004) {
			this.zoomBy(S.zv);
			S.zv *= 0.86;
		} else S.zv = 0;
		const spinning = S.mode === "3d" && S.spin && !this.RM && !this.dragging && !S.hover;
		const now = performance.now();
		if (spinning) {
			const dt = this.lastTick ? Math.min((now - this.lastTick) / 1000, 0.1) : 0;
			S.yaw += ((S.spinSpeed * Math.PI) / 180) * dt;
			this.lastTick = now;
		} else this.lastTick = 0;
		return moved > 0.0002 || S.zv !== 0 || spinning;
	}

	private zoomBy(v: number) {
		const S = this.S;
		const z = Math.max(0.5, Math.min(2.6, S.zoom * Math.exp(v)));
		const f = z / S.zoom;
		if (f === 1) {
			S.zv = 0;
			return;
		}
		const ax = S.zx - this.W / 2;
		const ay = S.zy - this.H / 2;
		S.ox = ax - (ax - S.ox) * f;
		S.oy = ay - (ay - S.oy) * f;
		S.zoom = z;
	}

	private project(): { cx: number; cy: number } {
		const S = this.S;
		const cx = this.W / 2 + S.ox;
		const cy = this.H / 2 + S.oy;
		const R = (Math.min(this.W, this.H) / 2) * 0.74 * S.zoom;
		const cyw = Math.cos(S.yaw);
		const syw = Math.sin(S.yaw);
		const cp = Math.cos(S.pitch);
		const sp = Math.sin(S.pitch);
		this.D.clear();
		for (const id of this.T.keys()) {
			const p = this.P.get(id);
			if (!p) continue;
			if (S.mode === "2d") this.D.set(id, { sx: cx + p.x * R, sy: cy + p.y * R, s: 1, z: 0 });
			else {
				const x1 = p.X * cyw + p.Z * syw;
				const z1 = -p.X * syw + p.Z * cyw;
				const y2 = p.Y * cp - z1 * sp;
				const z2 = p.Y * sp + z1 * cp;
				const s = 2.8 / (2.8 + z2);
				this.D.set(id, { sx: cx + x1 * R * s, sy: cy + y2 * R * s, s, z: z2 });
			}
		}
		return { cx, cy };
	}

	private rad(n: GNode): number {
		const d = this.D.get(n.id)!;
		const base = n.lvl === 0 ? 9 : n.lvl === 1 ? 5 + Math.min(3.5, Math.sqrt(n.deg) * 0.9) : 3.2 + Math.min(2, Math.sqrt(n.deg) * 0.5);
		return base * (this.S.mode === "3d" ? d.s : 1);
	}

	private fade(n: GNode): number {
		return this.S.mode === "3d" ? Math.max(0.25, Math.min(1, (this.D.get(n.id)!.s - 0.62) * 2.2)) : 1;
	}

	private edgeColor(e: GEdge): string {
		return this.col[e.kind];
	}

	private draw() {
		const { ctx, S, col, W, H } = this;
		ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		ctx.clearRect(0, 0, W, H);
		const g = this.graph;
		if (!g) return;
		const { cx } = this.project();
		const G = g.nodes;
		const h = S.hover || S.listHover;
		const hf = h && G.has(h) ? new Set([h]) : null;
		if (hf) for (const e of g.edges) {
			if (e.a === h) hf.add(e.b);
			if (e.b === h) hf.add(e.a);
		}

		const drag = this.linkDrag;
		const inDrag = (n: GNode) => n.id === drag?.source.id || n.id === this.dropTarget?.id;

		for (const e of g.edges) {
			const A = G.get(e.a)!;
			const B = G.get(e.b)!;
			const dA = this.D.get(e.a)!;
			const dB = this.D.get(e.b)!;
			let al = e.kind === "side" ? (A.lvl === 2 || B.lvl === 2 ? 0.4 : 0.5) : 0.85;
			al *= Math.min(this.fade(A), this.fade(B));
			const inc = !!hf && (e.a === h || e.b === h);
			if (hf) al = inc ? 1 : 0.07;
			if (drag) al *= 0.25;
			ctx.globalAlpha = al;
			ctx.strokeStyle = ctx.fillStyle = this.edgeColor(e);
			ctx.lineWidth = inc ? 2 : e.kind === "side" ? 1 : 1.3;
			ctx.beginPath();
			ctx.moveTo(dA.sx, dA.sy);
			ctx.lineTo(dB.sx, dB.sy);
			ctx.stroke();
			this.arrow(dA, B);
			if (e.both) this.arrow(dB, A);
		}

		ctx.globalAlpha = 1;
		if (drag) this.drawLinkDrag(drag);

		const ns = [...G.values()].sort((a, b) => this.D.get(b.id)!.z - this.D.get(a.id)!.z);
		for (const n of ns) {
			const d = this.D.get(n.id)!;
			const r = this.rad(n);
			if (drag && !inDrag(n)) {
				// Opaque base, so edges don't show through dimmed nodes.
				ctx.globalAlpha = 1;
				ctx.fillStyle = col.halo;
				ctx.beginPath();
				ctx.arc(d.sx, d.sy, r, 0, 7);
				ctx.fill();
			}
			ctx.globalAlpha = drag ? (inDrag(n) ? 1 : 0.55 * this.fade(n)) : (hf && !hf.has(n.id) ? 0.22 : 1) * this.fade(n);
			if (n.lvl === 0) {
				const a = ctx.globalAlpha;
				ctx.globalAlpha = a * 0.22;
				ctx.fillStyle = col.out;
				ctx.beginPath();
				ctx.arc(d.sx, d.sy, r + 6, 0, 7);
				ctx.fill();
				ctx.globalAlpha = a;
			}
			ctx.beginPath();
			ctx.arc(d.sx, d.sy, r, 0, 7);
			if (!n.exists && n.lvl) {
				ctx.fillStyle = col.halo;
				ctx.fill();
				ctx.setLineDash([2, 2]);
				ctx.strokeStyle = col.unresolved;
				ctx.lineWidth = 1.3;
				ctx.stroke();
				ctx.setLineDash([]);
			} else {
				ctx.fillStyle = n.lvl === 0 ? col.center : col[n.rel as "out" | "back" | "mutual" | "far" | "orphan"];
				ctx.fill();
			}
			if (n.id === S.open && n.lvl) this.ringAt(d, r + 3);
			if (n.id === h) this.ringAt(d, r + 2.5);
		}

		ctx.textBaseline = "middle";
		ctx.lineJoin = "round";
		const nameOrphans = ns.filter((n) => n.rel === "orphan").length <= MAX_NAMED_ORPHANS;
		for (const n of ns) {
			const d = this.D.get(n.id)!;
			const show = n.lvl <= 1 || S.labels || inDrag(n) || (n.rel === "orphan" && nameOrphans) || (hf && hf.has(n.id));
			if (!show) continue;
			if (S.mode === "3d" && n.lvl && d.s < (S.depth === 2 ? 0.9 : 0.82) && n.id !== h && !inDrag(n) && !(hf && hf.has(n.id))) continue;
			const r = this.rad(n) + (inDrag(n) ? 6 : 0);
			const full = n.id === h || n.lvl === 0 || inDrag(n);
			const max = n.lvl === 2 ? 14 : 18;
			let txt = full || n.label.length <= max ? n.label : n.label.slice(0, max - 1) + "…";
			ctx.font = (n.lvl === 0 ? "600 12px " : "11px ") + col.font;
			const dx = d.sx - cx;
			let x: number;
			let y = d.sy;
			if (n.lvl === 0 || Math.abs(dx) < 14) {
				ctx.textAlign = "center";
				x = d.sx;
				y = d.sy + r + (n.lvl === 0 ? 16 : 11);
			} else if (dx > 0) {
				ctx.textAlign = "left";
				x = d.sx + r + 4;
			} else {
				ctx.textAlign = "right";
				x = d.sx - r - 4;
			}
			const room = ctx.textAlign === "left" ? W - 4 - x : ctx.textAlign === "right" ? x - 4 : W - 8;
			let t2 = txt;
			while (t2.length > 4 && ctx.measureText(t2).width > room) t2 = t2.slice(0, -2) + "…";
			if (ctx.measureText(t2).width > room) {
				ctx.textAlign = "center";
				const half = ctx.measureText(txt).width / 2 + 4;
				x = Math.max(half, Math.min(W - half, d.sx));
				y = d.sy + r + 10;
			} else txt = t2;
			ctx.globalAlpha = drag ? (inDrag(n) ? 1 : 0.5 * this.fade(n)) : (hf && !hf.has(n.id) ? 0.2 : 1) * this.fade(n);
			ctx.lineWidth = 3.5;
			ctx.strokeStyle = col.halo;
			ctx.strokeText(txt, x, y);
			ctx.fillStyle = n.lvl === 0 || n.id === h || inDrag(n) ? col.text : n.lvl === 2 ? col.faint : col.muted;
			ctx.fillText(txt, x, y);
		}
		ctx.globalAlpha = 1;
	}

	/** What dropping the dragged link right now would do. */
	private dropState(source: GNode): "new" | "self" | "add" | "linked" | "missing" | "file" {
		const t = this.dropTarget;
		if (!t) return "new";
		if (t.id === source.id) return "self";
		if (!t.exists) return "missing";
		if (isAttachmentPath(t.id)) return "file";
		const linked = this.graph?.edges.some((e) => (e.a === t.id && e.b === source.id) || (e.both && e.a === source.id && e.b === t.id));
		return linked ? "linked" : "add";
	}

	/** The link being dragged. The arrow sits at the source because the dropped-on note will link to it. */
	private drawLinkDrag({ source, x, y }: { source: GNode; x: number; y: number }) {
		const { ctx, col } = this;
		const a = this.D.get(source.id);
		if (!a) return;
		const state = this.dropState(source);
		const color = state === "add" || state === "new" || state === "self" ? col.accent : col.unresolved;
		const ar = this.rad(source);
		const halo = (cx: number, cy: number, r: number) => {
			ctx.fillStyle = ctx.strokeStyle = color;
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, 7);
			ctx.globalAlpha = 0.2;
			ctx.fill();
			ctx.globalAlpha = 1;
			ctx.stroke();
		};
		halo(a.sx, a.sy, ar + 4);
		if (state === "self") return;

		const t = this.dropTarget && this.D.get(this.dropTarget.id);
		const ex = t ? t.sx : x;
		const ey = t ? t.sy : y;
		const er = t ? this.rad(this.dropTarget!) + 6 : 7;
		const dx = ex - a.sx;
		const dy = ey - a.sy;
		const len = Math.hypot(dx, dy);
		if (len > ar + er + 14) {
			const from = Math.atan2(dy, dx);
			const tipX = a.sx + Math.cos(from) * (ar + 6);
			const tipY = a.sy + Math.sin(from) * (ar + 6);
			ctx.strokeStyle = ctx.fillStyle = color;
			ctx.lineCap = "round";
			ctx.beginPath();
			ctx.moveTo(tipX + Math.cos(from) * 6, tipY + Math.sin(from) * 6);
			ctx.lineTo(ex - Math.cos(from) * er, ey - Math.sin(from) * er);
			ctx.globalAlpha = 0.2;
			ctx.lineWidth = 7;
			ctx.stroke();
			ctx.globalAlpha = 1;
			ctx.lineWidth = 2;
			ctx.stroke();
			ctx.lineCap = "butt";
			ctx.beginPath();
			ctx.moveTo(tipX, tipY);
			ctx.lineTo(tipX + Math.cos(from + 0.45) * 10, tipY + Math.sin(from + 0.45) * 10);
			ctx.lineTo(tipX + Math.cos(from - 0.45) * 10, tipY + Math.sin(from - 0.45) * 10);
			ctx.closePath();
			ctx.fill();
		}
		halo(ex, ey, er);
		if (!t) {
			// A "+" node under the cursor: dropping here makes a new note.
			ctx.beginPath();
			ctx.moveTo(ex - 3, ey);
			ctx.lineTo(ex + 3, ey);
			ctx.moveTo(ex, ey - 3);
			ctx.lineTo(ex, ey + 3);
			ctx.stroke();
		}
	}

	private ringAt(d: Drawn, r: number) {
		const ctx = this.ctx;
		ctx.strokeStyle = this.col.ring;
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.arc(d.sx, d.sy, r, 0, 7);
		ctx.stroke();
	}

	private arrow(A: Drawn, Bn: GNode) {
		const B = this.D.get(Bn.id)!;
		const dx = B.sx - A.sx;
		const dy = B.sy - A.sy;
		const d = Math.hypot(dx, dy);
		if (d < 20) return;
		const ux = dx / d;
		const uy = dy / d;
		const r = this.rad(Bn) + 2.5;
		const tx = B.sx - ux * r;
		const ty = B.sy - uy * r;
		const s = 5;
		const ctx = this.ctx;
		ctx.beginPath();
		ctx.moveTo(tx, ty);
		ctx.lineTo(tx - ux * s - uy * s * 0.6, ty - uy * s + ux * s * 0.6);
		ctx.lineTo(tx - ux * s + uy * s * 0.6, ty - uy * s - ux * s * 0.6);
		ctx.closePath();
		ctx.fill();
	}

	hitTest(x: number, y: number): GNode | null {
		const g = this.graph;
		if (!g || !this.D.size) return null;
		const ns = [...g.nodes.values()].filter((n) => this.D.has(n.id)).sort((a, b) => this.D.get(a.id)!.z - this.D.get(b.id)!.z);
		for (const n of ns) {
			const d = this.D.get(n.id)!;
			if (Math.hypot(d.sx - x, d.sy - y) <= this.rad(n) + 4) return n;
		}
		return null;
	}

	private local(ev: MouseEvent) {
		const r = this.canvas.getBoundingClientRect();
		return { x: ev.clientX - r.left, y: ev.clientY - r.top };
	}

	private setHover(n: GNode | null, ev: MouseEvent | null) {
		const id = n ? n.id : null;
		if (id === this.S.hover) {
			if (n) this.placeTooltip(n);
			return;
		}
		this.S.hover = id;
		this.canvas.style.cursor = n ? "pointer" : "";
		if (n) {
			this.fillTooltip(n);
			this.placeTooltip(n);
		} else this.tooltip.style.display = "none";
		this.cb.onHover?.(n, ev);
		this.wake();
	}

	private fillTooltip(n: GNode) {
		const tt = this.tooltip;
		tt.replaceChildren();
		const doc = tt.ownerDocument;
		const add = (cls: string, text: string) => {
			const el = doc.createElement("div");
			el.className = cls;
			el.textContent = text;
			tt.appendChild(el);
		};
		add("mg-tt-title", n.label);
		if (n.folder) add("mg-tt-folder", n.folder);
		add("mg-tt-rel", relationText(n, this.graph!.nodes));
		add("mg-tt-counts", n.exists ? `${n.inCount} in · ${n.outCount} out` : "Not created yet");
		tt.style.display = "";
	}

	private placeTooltip(n: GNode) {
		const d = this.D.get(n.id);
		if (!d) return;
		const tt = this.tooltip;
		const w = tt.offsetWidth;
		const hgt = tt.offsetHeight;
		let x = d.sx + 12;
		let y = d.sy + 12;
		if (x + w > this.W - 4) x = d.sx - 12 - w;
		if (y + hgt > this.H - 4) y = d.sy - 12 - hgt;
		tt.style.left = Math.max(4, x) + "px";
		tt.style.top = Math.max(4, y) + "px";
	}

	private onWheel = (ev: WheelEvent) => {
		ev.preventDefault();
		const S = this.S;
		const p = this.local(ev);
		S.zx = p.x;
		S.zy = p.y;
		const d = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
		S.zv = Math.max(-0.12, Math.min(0.12, S.zv - d * 0.00035));
		if (this.RM) {
			this.zoomBy(S.zv * 4);
			S.zv = 0;
		}
		this.wake();
	};

	private onPointerDown = (ev: PointerEvent) => {
		const p = this.local(ev);
		this.pointers.set(ev.pointerId, p);
		if (ev.button === 1) ev.preventDefault();
		this.canvas.setPointerCapture?.(ev.pointerId);
		if (this.pointers.size === 2) {
			const [a, b] = [...this.pointers.values()];
			this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
			if (this.down) this.down.moved = true;
			this.downNode = null;
			this.endLinkDrag();
			return;
		}
		// Shift-drag from a node draws a link; from empty space it pans.
		this.downNode = ev.button === 0 && ev.shiftKey ? this.hitTest(p.x, p.y) : null;
		this.down = { x: p.x, y: p.y, button: ev.button, moved: false, pan: ev.button === 2 || ev.shiftKey };
	};

	private onPointerMove = (ev: PointerEvent) => {
		const p = this.local(ev);
		const prev = this.pointers.get(ev.pointerId);
		if (prev && this.pointers.size === 2) {
			this.pointers.set(ev.pointerId, p);
			const [a, b] = [...this.pointers.values()];
			const dist = Math.hypot(a.x - b.x, a.y - b.y);
			if (this.pinch > 0 && dist > 0) {
				this.S.zx = (a.x + b.x) / 2;
				this.S.zy = (a.y + b.y) / 2;
				this.zoomBy(Math.log(dist / this.pinch));
				this.wake();
			}
			this.pinch = dist;
			return;
		}
		if (prev && this.down) {
			this.pointers.set(ev.pointerId, p);
			if (this.linkDrag) {
				this.linkDrag.x = p.x;
				this.linkDrag.y = p.y;
				this.dropTarget = this.hitTest(p.x, p.y);
				this.updateChip();
				this.wake();
				return;
			}
			if (this.downNode && !this.down.moved && Math.hypot(p.x - this.down.x, p.y - this.down.y) > 4) {
				this.linkDrag = { source: this.downNode, x: p.x, y: p.y };
				this.down.moved = true;
				this.dragging = true;
				this.setHover(null, null);
				this.canvas.style.cursor = "grabbing";
				this.container.classList.add("mg-linking");
				this.dropTarget = this.hitTest(p.x, p.y);
				this.updateChip();
				this.wake();
				return;
			}
			if (!this.down.moved && Math.hypot(p.x - this.down.x, p.y - this.down.y) > 4) {
				this.down.moved = true;
				this.dragging = true;
				this.setHover(null, null);
			}
			if (this.down.moved) {
				const dx = p.x - prev.x;
				const dy = p.y - prev.y;
				const S = this.S;
				if (S.mode === "2d" || this.down.pan) {
					S.ox += dx;
					S.oy += dy;
				} else {
					S.yaw += dx * 0.01;
					S.pitch = Math.max(-1.3, Math.min(1.3, S.pitch + dy * 0.01));
				}
				this.wake();
			}
			return;
		}
		if (ev.pointerType === "touch") return;
		this.setHover(this.hitTest(p.x, p.y), ev);
	};

	private onPointerUp = (ev: PointerEvent) => {
		const down = this.down;
		this.pointers.delete(ev.pointerId);
		this.canvas.releasePointerCapture?.(ev.pointerId);
		if (this.pointers.size > 0) return;
		this.down = null;
		this.downNode = null;
		this.dragging = false;
		this.pinch = 0;
		if (this.linkDrag) {
			const { source } = this.linkDrag;
			const p = this.local(ev);
			const target = this.hitTest(p.x, p.y);
			this.endLinkDrag();
			if (target?.id !== source.id) this.cb.onDropLink?.(source, target ?? null, p.x, p.y);
			return this.wake();
		}
		if (!down || down.moved) return this.wake();
		const p = this.local(ev);
		const n = this.hitTest(p.x, p.y);
		if (!n) return;
		if (down.button === 0) this.cb.onOpen?.(n, ev, false);
		else if (down.button === 1) this.cb.onOpen?.(n, ev, true);
		else if (down.button === 2) this.cb.onContext?.(n, ev);
	};

	private onPointerCancel = (ev: PointerEvent) => {
		this.pointers.delete(ev.pointerId);
		if (this.pointers.size) return;
		this.down = null;
		this.downNode = null;
		this.dragging = false;
		this.pinch = 0;
		this.endLinkDrag();
		this.wake();
	};

	private updateChip() {
		if (!this.linkDrag) return;
		const { source } = this.linkDrag;
		const state = this.dropState(source);
		const from = source.label;
		const to = this.dropTarget?.label ?? "";
		const text = {
			new: `New or existing note → ${from}`,
			self: `Drag to a note or empty space`,
			add: `${to} → ${from}`,
			linked: `${to} already links to ${from}`,
			missing: `${to} doesn't exist yet`,
			file: `${to} isn't a note`,
		}[state];
		if (this.chip.textContent !== text) this.chip.textContent = text;
		this.chip.classList.toggle("is-blocked", state === "linked" || state === "missing" || state === "file");
		this.chip.style.display = "";
	}

	private endLinkDrag() {
		this.linkDrag = null;
		this.dropTarget = null;
		this.chip.style.display = "none";
		this.container.classList.remove("mg-linking");
		this.canvas.style.cursor = "";
	}

	private onPointerLeave = (ev: PointerEvent) => {
		if (!this.down) this.setHover(null, ev);
	};

	private onContextMenu = (ev: MouseEvent) => {
		ev.preventDefault();
	};

	private onDblClick = (ev: MouseEvent) => {
		const p = this.local(ev);
		if (!this.hitTest(p.x, p.y)) this.resetView();
	};
}
