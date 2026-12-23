import { ItemView, Keymap, Menu, Notice, TFile, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { basename, buildGraph, folderOf, type Filters, type GNode, type Graph, type ListItem } from "./graph";
import { insertBacklink, newNoteContent, sanitizeName, uniqueNotePath } from "./backlinks";
import type { Lay } from "./layout";
import { GraphRenderer, type Mode } from "./renderer";
import { listResizer, type ListResizer } from "./resize";
import { FILTER_LABELS } from "./settings";
import type MiniGraphPlugin from "./main";

export const VIEW_TYPE = "mini-graph-view";

interface PersistedState {
	mode?: Mode;
	depth?: 1 | 2;
	lay?: Lay;
	filters?: Partial<Filters>;
	pinned?: boolean;
	spin?: boolean;
	center?: string;
	filtersOpen?: boolean;
	orphans?: boolean;
	listShare?: number | null;
}

/** Most orphan rows listed, so a large vault stays responsive. */
const MAX_ORPHAN_ROWS = 200;

type Seg<T> = { el: HTMLElement; set: (v: T) => void };

export class MiniGraphView extends ItemView {
	private renderer: GraphRenderer | null = null;
	private mode: Mode;
	private depth: 1 | 2;
	private lay: Lay;
	private filters: Filters;
	private spin: boolean;
	private pinned = false;
	private filtersOpen = false;
	private orphans = false;
	private listShare: number | null = null;
	private listCenter = "";
	private center = "";
	private past: string[] = [];
	private future: string[] = [];
	private graph: Graph | null = null;

	private graphEl!: HTMLElement;
	private listEl!: HTMLElement;
	private listHandle!: HTMLElement;
	private listResizer!: ListResizer;
	private filtersEl!: HTMLElement;
	private emptyEl!: HTMLElement;
	private moreEl!: HTMLElement;
	private segMode!: Seg<Mode>;
	private segDepth!: Seg<1 | 2>;
	private segLay!: Seg<Lay>;
	private spinBtn!: HTMLElement;
	private pinBtn!: HTMLElement;
	private backBtn!: HTMLElement;
	private fwdBtn!: HTMLElement;
	private filterBtn!: HTMLElement;
	private orphanBtn!: HTMLElement;
	private orphanLegend!: HTMLElement;

	constructor(leaf: WorkspaceLeaf, private plugin: MiniGraphPlugin) {
		super(leaf);
		const s = plugin.settings;
		this.mode = s.mode;
		this.depth = s.depth;
		this.lay = s.lay;
		this.filters = { ...s.filters };
		this.spin = s.spin;
	}

	getViewType() {
		return VIEW_TYPE;
	}

	getDisplayText() {
		return "Mini graph";
	}

	getIcon() {
		return "waypoints";
	}

	getState(): Record<string, unknown> {
		const st: PersistedState = {
			mode: this.mode,
			depth: this.depth,
			lay: this.lay,
			filters: { ...this.filters },
			pinned: this.pinned,
			spin: this.spin,
			filtersOpen: this.filtersOpen,
			orphans: this.orphans,
			listShare: this.listShare,
		};
		if (this.pinned && this.center) st.center = this.center;
		return { ...super.getState(), ...st };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const st = (state ?? {}) as PersistedState;
		if (st.mode === "2d" || st.mode === "3d") this.mode = st.mode;
		if (st.depth === 1 || st.depth === 2) this.depth = st.depth;
		if (st.lay === "split" || st.lay === "ring") this.lay = st.lay;
		if (st.filters) this.filters = { ...this.filters, ...st.filters };
		if (typeof st.pinned === "boolean") this.pinned = st.pinned;
		if (typeof st.spin === "boolean") this.spin = st.spin;
		if (typeof st.filtersOpen === "boolean") this.filtersOpen = st.filtersOpen;
		if (typeof st.orphans === "boolean") this.orphans = st.orphans;
		if (st.listShare === null || (typeof st.listShare === "number" && st.listShare > 0 && st.listShare <= 1)) this.listShare = st.listShare;
		if (this.pinned && st.center) this.center = st.center;
		await super.setState(state, result);
		if (this.renderer) {
			this.syncControls();
			this.refresh();
		}
	}

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass("mg-view");

		const bar = root.createDiv("mg-toolbar");
		this.backBtn = this.iconBtn(bar, "arrow-left", "Back", () => this.historyStep(-1));
		this.fwdBtn = this.iconBtn(bar, "arrow-right", "Forward", () => this.historyStep(1));
		this.segMode = this.seg(bar, [["2d", "2D"], ["3d", "3D"]], "View", (v) => this.setMode(v));
		this.segDepth = this.seg(bar, [[1, "1"], [2, "2"]], "Depth", (v) => this.setDepth(v));
		this.segLay = this.seg(bar, [["split", "Split"], ["ring", "Ring"]], "Layout", (v) => this.setLay(v));
		this.orphanBtn = this.iconBtn(bar, "unlink", "", () => this.toggleOrphans());
		this.spinBtn = this.iconBtn(bar, "rotate-3d", "Spin", () => this.toggleSpin());
		bar.createDiv("mg-spacer");
		this.pinBtn = this.iconBtn(bar, "pin", "", () => this.togglePin());
		this.filterBtn = this.iconBtn(bar, "filter", "Filters", () => {
			this.filtersOpen = !this.filtersOpen;
			this.syncControls();
			this.app.workspace.requestSaveLayout();
		});

		this.filtersEl = root.createDiv("mg-filters");
		for (const [key, label] of FILTER_LABELS) {
			const lab = this.filtersEl.createEl("label", { cls: "mg-chip" });
			const cb = lab.createEl("input", { type: "checkbox" });
			cb.dataset.key = key;
			lab.createSpan({ text: label });
			cb.addEventListener("change", () => {
				this.filters[key] = cb.checked;
				if (key === "labels" && this.renderer) {
					this.renderer.S.labels = cb.checked;
					this.renderer.wake();
				} else this.refresh();
				this.app.workspace.requestSaveLayout();
			});
		}

		this.graphEl = root.createDiv("mg-graph");
		this.renderer = new GraphRenderer(
			this.graphEl,
			{
				onHover: (n, ev) => this.hoverLink(n, ev),
				onOpen: (n, ev, tab) => this.openNode(n.id, n.exists, ev, tab),
				onContext: (n, ev) => this.contextMenu(n.id, ev),
				onDropLink: (source, target, x, y) => void this.dropLink(source, target, x, y),
			},
			{ mode: this.mode, depth: this.depth, lay: this.lay, labels: this.filters.labels, spin: this.spin },
		);
		this.emptyEl = this.graphEl.createDiv("mg-empty");
		this.moreEl = this.graphEl.createDiv("mg-more");
		const legend = this.graphEl.createDiv("mg-legend");
		for (const [cls, text] of [
			["out", "Outgoing"],
			["back", "Backlink"],
			["mutual", "Both ways"],
			["far", "2nd degree"],
			["unresolved", "Not created"],
			["orphan", "Orphan"],
		]) {
			const it = legend.createSpan("mg-legend-item");
			it.createSpan(`mg-dot mg-dot-${cls}`);
			it.createSpan({ text });
			if (cls === "orphan") this.orphanLegend = it;
		}
		this.listHandle = root.createDiv({
			cls: "mg-list-handle",
			attr: { role: "separator", "aria-orientation": "horizontal", "aria-label": "Drag to resize the list, double-click to reset", tabindex: "0" },
		});
		this.listEl = root.createDiv("mg-list");
		this.listResizer = listResizer(root, this.graphEl, this.listHandle, this.listEl, (share) => {
			this.listShare = share;
			this.app.workspace.requestSaveLayout();
		});

		this.registerEvent(this.app.workspace.on("file-open", (f) => this.onActiveFile(f)));
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.onActiveFile(this.app.workspace.getActiveFile())));
		this.registerEvent(this.app.workspace.on("css-change", () => this.renderer?.refreshColors()));
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				const swap = (p: string) => (p === oldPath ? file.path : p);
				this.center = swap(this.center);
				this.past = this.past.map(swap);
				this.future = this.future.map(swap);
			}),
		);

		if (!this.center) this.center = this.app.workspace.getActiveFile()?.path ?? "";
		this.syncControls();
		this.refresh();
	}

	async onClose() {
		this.renderer?.destroy();
		this.renderer = null;
	}

	applySettings() {
		this.syncControls();
		this.refresh();
	}

	refresh() {
		const r = this.renderer;
		if (!r) return;
		const s = this.plugin.settings;
		r.S.open = this.app.workspace.getActiveFile()?.path ?? "";
		Object.assign(r.S, { mode: this.mode, depth: this.depth, lay: this.lay, labels: this.filters.labels, spin: this.spin, spinSpeed: s.spinSpeed });
		this.graph = this.center
			? buildGraph(this.plugin.index, {
					center: this.center,
					depth: this.depth,
					filters: this.filters,
					maxL1: s.maxL1,
					maxL2: s.maxL2,
					isDaily: this.plugin.isDaily,
					exists: (id) => this.app.vault.getAbstractFileByPath(id) instanceof TFile,
					orphansFrom: this.orphans ? this.app.vault.getMarkdownFiles().map((f) => f.path) : undefined,
				})
			: null;
		r.setGraph(this.graph);
		this.renderOverlays();
		this.renderList();
		this.syncControls();
	}

	toggleMode() {
		this.setMode(this.mode === "2d" ? "3d" : "2d");
	}

	toggleDepth() {
		this.setDepth(this.depth === 1 ? 2 : 1);
	}

	togglePin() {
		this.pinned = !this.pinned;
		if (!this.pinned) {
			const f = this.app.workspace.getActiveFile();
			if (f && f.path !== this.center) this.navigate(f.path);
		}
		this.syncControls();
		this.app.workspace.requestSaveLayout();
	}

	private toggleOrphans() {
		this.orphans = !this.orphans;
		this.refresh();
		this.app.workspace.requestSaveLayout();
	}

	private toggleSpin() {
		this.spin = !this.spin;
		if (this.renderer) {
			this.renderer.S.spin = this.spin;
			this.renderer.wake();
		}
		this.syncControls();
		this.app.workspace.requestSaveLayout();
	}

	private setMode(m: Mode) {
		this.mode = m;
		if (this.renderer) {
			this.renderer.S.mode = m;
			this.renderer.wake();
		}
		this.syncControls();
		this.app.workspace.requestSaveLayout();
	}

	private setDepth(d: 1 | 2) {
		this.depth = d;
		this.refresh();
		this.app.workspace.requestSaveLayout();
	}

	private setLay(l: Lay) {
		this.lay = l;
		if (this.renderer) {
			this.renderer.S.lay = l;
			this.renderer.relayout();
		}
		this.syncControls();
		this.app.workspace.requestSaveLayout();
	}

	private onActiveFile(f: TFile | null) {
		if (!this.renderer) return;
		const path = f?.path ?? "";
		if (!this.pinned && f && path !== this.center) {
			this.navigate(path);
			return;
		}
		if (f && this.renderer.S.open !== path) {
			this.renderer.S.open = path;
			this.renderer.wake();
		}
	}

	private navigate(id: string) {
		if (id === this.center) return;
		if (this.center) this.past.push(this.center);
		if (this.past.length > 100) this.past.shift();
		this.future = [];
		this.center = id;
		this.refresh();
		if (this.pinned) this.app.workspace.requestSaveLayout();
	}

	private historyStep(dir: -1 | 1) {
		const from = dir < 0 ? this.past : this.future;
		const to = dir < 0 ? this.future : this.past;
		const id = from.pop();
		if (!id) return;
		if (this.center) to.push(this.center);
		this.center = id;
		this.refresh();
		if (!this.pinned && this.app.vault.getAbstractFileByPath(id) instanceof TFile) void this.app.workspace.openLinkText(id, "", false);
	}

	private async openNode(id: string, exists: boolean, ev: MouseEvent, forceTab: boolean) {
		const mod = forceTab ? "tab" : Keymap.isModEvent(ev);
		if (exists && !mod) this.navigate(id);
		await this.app.workspace.openLinkText(id, this.center, mod);
		if (!exists && !mod) {
			const f = this.app.workspace.getActiveFile();
			if (f) {
				this.plugin.rebuildIndex();
				this.navigate(f.path);
			}
		}
	}

	private async dropLink(source: GNode, target: GNode | null, x: number, y: number) {
		if (target) {
			await this.addBacklinkTo(target.id, source.id);
			return;
		}
		this.showNamingPrompt(source, x, y);
	}

	private async addBacklinkTo(targetId: string, sourceId: string) {
		const file = this.app.vault.getAbstractFileByPath(targetId);
		if (!(file instanceof TFile)) {
			new Notice(`"${targetId}" doesn't exist yet. Click it to create it first.`);
			return;
		}
		// Anything else (PDF, image, canvas) would be corrupted by a text edit.
		if (file.extension.toLowerCase() !== "md") {
			new Notice(`Can't add a link to "${file.name}": only notes can be edited.`);
			return;
		}
		const resolve = (linkpath: string) => this.app.metadataCache.getFirstLinkpathDest(linkpath, file.path)?.path ?? null;
		let changed = false;
		try {
			await this.app.vault.process(file, (content) => {
				const next = insertBacklink(content, sourceId, resolve);
				changed = next !== content;
				return next;
			});
		} catch (e) {
			this.reportError(`Couldn't add a link to "${file.basename}"`, e);
			return;
		}
		// The graph refreshes once Obsidian has re-indexed the file ("resolved" event).
		new Notice(changed ? `Linked "${file.basename}" to "${basename(sourceId)}".` : `"${file.basename}" already links to "${basename(sourceId)}".`);
	}

	private newNoteFolder(source: GNode): string {
		return folderOf(source.exists ? source.id : this.center);
	}

	/** The existing note a typed name refers to, resolved the way Obsidian resolves links. */
	private findNote(raw: string, source: GNode): TFile | null {
		const name = raw.trim();
		if (!name) return null;
		for (const linkpath of [name, sanitizeName(name)]) {
			const file = this.app.metadataCache.getFirstLinkpathDest(linkpath, source.id);
			if (file && file.extension.toLowerCase() === "md" && file.path !== source.id) return file;
		}
		return null;
	}

	private showNamingPrompt(source: GNode, x: number, y: number) {
		this.graphEl.querySelector(".mg-name-prompt")?.remove();
		const folder = this.newNoteFolder(source);
		const prompt = this.graphEl.createDiv("mg-name-prompt");
		prompt.style.left = Math.max(4, Math.min(this.graphEl.clientWidth - 260, x)) + "px";
		prompt.style.top = Math.max(4, Math.min(this.graphEl.clientHeight - 44, y)) + "px";
		const hint = prompt.createSpan({ cls: "mg-name-hint" });
		const input = prompt.createEl("input", { cls: "mg-name-input", attr: { placeholder: "New or existing note…", "aria-label": "New or existing note name" } });
		const updateHint = () => {
			const existing = this.findNote(input.value, source);
			hint.setText(existing ? "Link:" : folder ? `${folder}/` : "");
			hint.title = existing ? existing.path : "";
		};
		updateHint();
		let done = false;
		const finish = (raw: string) => {
			if (done) return;
			done = true;
			prompt.remove();
			if (raw.trim()) void this.createOrLink(source, raw);
		};
		input.addEventListener("input", updateHint);
		input.addEventListener("keydown", (ev) => {
			if (ev.isComposing) return;
			if (ev.key === "Enter") finish(input.value);
			else if (ev.key === "Escape") finish("");
		});
		// Clicking elsewhere cancels; switching to another window keeps the prompt.
		input.addEventListener("blur", () => {
			if (input.ownerDocument.hasFocus()) finish("");
		});
		input.focus();
	}

	private async createOrLink(source: GNode, raw: string) {
		const existing = this.findNote(raw, source);
		if (existing) {
			await this.addBacklinkTo(existing.path, source.id);
			return;
		}
		const path = uniqueNotePath(this.newNoteFolder(source), raw, (p) => !!this.app.vault.getAbstractFileByPath(p));
		try {
			await this.app.vault.create(path, newNoteContent(source.id));
		} catch (e) {
			this.reportError(`Couldn't create "${path}"`, e);
			return;
		}
		this.plugin.rebuildIndex();
		await this.app.workspace.openLinkText(path, this.center, false);
		this.navigate(path);
	}

	private reportError(message: string, e: unknown) {
		console.error("Mini Graph:", e);
		new Notice(`${message}: ${e instanceof Error ? e.message : String(e)}`);
	}

	private contextMenu(id: string, ev: MouseEvent) {
		const file = this.app.vault.getAbstractFileByPath(id);
		if (!(file instanceof TFile)) return;
		const menu = new Menu();
		this.app.workspace.trigger("file-menu", menu, file, "mini-graph", this.leaf);
		menu.showAtMouseEvent(ev);
	}

	private hoverLink(n: GNode | null, ev: MouseEvent | null) {
		if (!n || !ev || !n.exists || !this.renderer) return;
		this.app.workspace.trigger("hover-link", {
			event: ev,
			source: VIEW_TYPE,
			hoverParent: this,
			targetEl: this.renderer.canvas,
			linktext: n.id,
			sourcePath: this.center,
		});
	}

	private renderOverlays() {
		const g = this.graph;
		this.emptyEl.toggle(!g || g.nodes.size <= 1);
		this.emptyEl.setText(!g ? "Open a note to see its links." : "This note has no links yet.");
		const more: string[] = [];
		if (g?.hiddenL1) more.push(`+${g.hiddenL1} more neighbours`);
		if (g?.hiddenL2) more.push(`+${g.hiddenL2} more 2nd degree`);
		if (g?.hiddenOrphans) more.push(`+${g.hiddenOrphans} more orphans`);
		this.moreEl.toggle(more.length > 0);
		this.moreEl.setText(more.join(" · "));
		this.moreEl.title = more.length ? "Not drawn to keep the graph readable; direct links and orphans are listed below." : "";
	}

	private renderList() {
		const el = this.listEl;
		// Refreshes happen while you edit: keep the scroll position unless the centre changed.
		const scroll = this.listCenter === this.center ? el.scrollTop : 0;
		this.listCenter = this.center;
		el.empty();
		const g = this.graph;
		el.toggle(this.plugin.settings.showList && !!g);
		if (!g) return;
		const section = (title: string, items: ListItem[], total = items.length) => {
			const sec = el.createDiv("mg-list-section");
			sec.createDiv({ cls: "mg-list-title", text: `${title} (${total})` });
			if (!items.length) sec.createDiv({ cls: "mg-list-none", text: "None" });
			for (const it of items) {
				const row = sec.createDiv("mg-row");
				row.createSpan(`mg-dot mg-dot-${it.exists ? it.rel : "unresolved"}`);
				row.createSpan({ cls: "mg-row-name", text: it.label });
				if (it.folder) row.createSpan({ cls: "mg-row-folder", text: it.folder });
				row.addEventListener("mouseenter", (ev) => {
					this.renderer?.setListHover(it.id);
					if (it.exists)
						this.app.workspace.trigger("hover-link", {
							event: ev,
							source: VIEW_TYPE,
							hoverParent: this,
							targetEl: row,
							linktext: it.id,
							sourcePath: this.center,
						});
				});
				row.addEventListener("mouseleave", () => this.renderer?.setListHover(null));
				row.addEventListener("click", (ev) => void this.openNode(it.id, it.exists, ev, false));
				row.addEventListener("auxclick", (ev) => {
					if (ev.button === 1) void this.openNode(it.id, it.exists, ev, true);
				});
				row.addEventListener("contextmenu", (ev) => {
					ev.preventDefault();
					this.contextMenu(it.id, ev);
				});
			}
		};
		if (g.orphans) {
			section("Orphans", g.orphans.slice(0, MAX_ORPHAN_ROWS), g.orphans.length);
			const rest = g.orphans.length - MAX_ORPHAN_ROWS;
			if (rest > 0) el.lastElementChild?.createDiv({ cls: "mg-list-none", text: `+${rest} more` });
		}
		section("Outgoing links", g.outgoing);
		section("Backlinks", g.backlinks);
		el.scrollTop = scroll;
	}

	private syncControls() {
		if (!this.renderer) return;
		this.segMode.set(this.mode);
		this.segDepth.set(this.depth);
		this.segLay.set(this.lay);
		const rm = this.renderer.reducedMotion;
		this.spinBtn.toggle(this.mode === "3d" && !rm);
		this.spinBtn.toggleClass("is-active", this.spin);
		this.orphanBtn.setAttr("aria-label", this.orphans ? "Hide orphans" : "Show orphans: notes with no links to other notes");
		this.orphanBtn.toggleClass("is-active", this.orphans);
		this.orphanLegend.toggle(this.orphans);
		setIcon(this.pinBtn, this.pinned ? "pin" : "locate-fixed");
		this.pinBtn.setAttr("aria-label", this.pinned ? "Pinned: click to follow the active note" : "Following the active note: click to pin");
		this.pinBtn.toggleClass("is-active", this.pinned);
		this.backBtn.toggleClass("is-disabled", !this.past.length);
		this.fwdBtn.toggleClass("is-disabled", !this.future.length);
		this.filterBtn.toggleClass("is-active", this.filtersOpen);
		this.filtersEl.toggle(this.filtersOpen);
		this.filtersEl.querySelectorAll("input").forEach((cb) => {
			cb.checked = this.filters[cb.dataset.key as keyof Filters];
		});
		const showList = this.plugin.settings.showList && !!this.graph;
		this.listEl.toggle(showList);
		this.listHandle.toggle(showList);
		this.listResizer.set(this.listShare);
	}

	private iconBtn(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLElement {
		const b = parent.createDiv({ cls: "clickable-icon mg-btn", attr: { "aria-label": label } });
		setIcon(b, icon);
		b.addEventListener("click", onClick);
		return b;
	}

	private seg<T>(parent: HTMLElement, opts: [T, string][], label: string, onPick: (v: T) => void): Seg<T> {
		const el = parent.createDiv({ cls: "mg-seg", attr: { "aria-label": label, role: "group" } });
		const btns = opts.map(([v, text]) => {
			const b = el.createEl("button", { text, cls: "mg-seg-btn" });
			b.addEventListener("click", () => onPick(v));
			return [v, b] as const;
		});
		return {
			el,
			set: (cur) => btns.forEach(([v, b]) => b.toggleClass("is-active", v === cur)),
		};
	}
}
