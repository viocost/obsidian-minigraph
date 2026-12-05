import { debounce, Plugin, type WorkspaceLeaf } from "obsidian";
import { LinkIndex, makeDailyMatcher } from "./graph";
import { DEFAULT_FILTERS } from "./graph";
import { DEFAULT_SETTINGS, MiniGraphSettingTab, type MiniGraphSettings } from "./settings";
import { MiniGraphView, VIEW_TYPE } from "./view";

interface DailyNotesInternal {
	internalPlugins?: { getPluginById?: (id: string) => { enabled?: boolean; instance?: { options?: { folder?: string } } } | null };
}

export default class MiniGraphPlugin extends Plugin {
	settings!: MiniGraphSettings;
	index = new LinkIndex({}, {});
	isDaily: (id: string) => boolean = () => false;

	async onload() {
		await this.loadSettings();
		this.registerView(VIEW_TYPE, (leaf) => new MiniGraphView(leaf, this));
		this.registerHoverLinkSource(VIEW_TYPE, { display: "Mini graph", defaultMod: true });

		this.addRibbonIcon("waypoints", "Open mini graph", () => this.activateView());
		this.addCommand({ id: "open", name: "Open mini graph", callback: () => this.activateView() });
		this.addCommand({ id: "toggle-mode", name: "Toggle 2D/3D", callback: () => this.withView((v) => v.toggleMode()) });
		this.addCommand({ id: "toggle-depth", name: "Toggle depth", callback: () => this.withView((v) => v.toggleDepth()) });
		this.addCommand({ id: "toggle-pin", name: "Pin/unpin", callback: () => this.withView((v) => v.togglePin()) });
		this.addSettingTab(new MiniGraphSettingTab(this.app, this));

		const rebuild = debounce(() => this.rebuildIndex(), 250, true);
		this.registerEvent(this.app.metadataCache.on("resolved", rebuild));
		this.registerEvent(this.app.vault.on("rename", rebuild));
		this.registerEvent(this.app.vault.on("delete", rebuild));

		this.app.workspace.onLayoutReady(async () => {
			this.rebuildIndex();
			if (!this.settings.opened) {
				await this.activateView();
				this.settings.opened = true;
				await this.saveData(this.settings);
			}
		});
	}

	views(): MiniGraphView[] {
		return this.app.workspace
			.getLeavesOfType(VIEW_TYPE)
			.map((l) => l.view)
			.filter((v): v is MiniGraphView => v instanceof MiniGraphView);
	}

	private withView(fn: (v: MiniGraphView) => void) {
		const active = this.app.workspace.getActiveViewOfType(MiniGraphView);
		const v = active ?? this.views()[0];
		if (v) fn(v);
	}

	rebuildIndex() {
		const mc = this.app.metadataCache;
		this.index = new LinkIndex(mc.resolvedLinks, mc.unresolvedLinks);
		this.isDaily = makeDailyMatcher(this.dailyFolder(), this.settings.dailyPattern);
		for (const v of this.views()) v.refresh();
	}

	private dailyFolder(): string {
		if (this.settings.dailyFolder) return this.settings.dailyFolder;
		const dn = (this.app as unknown as DailyNotesInternal).internalPlugins?.getPluginById?.("daily-notes");
		return (dn?.enabled && dn.instance?.options?.folder) || "";
	}

	async activateView() {
		const ws = this.app.workspace;
		let leaf: WorkspaceLeaf | null = ws.getLeavesOfType(VIEW_TYPE)[0] ?? null;
		if (!leaf) {
			leaf = ws.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await ws.revealLeaf(leaf);
	}

	async loadSettings() {
		const data = ((await this.loadData()) ?? {}) as Partial<MiniGraphSettings>;
		this.settings = { ...DEFAULT_SETTINGS, ...data, filters: { ...DEFAULT_FILTERS, ...data.filters } };
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.rebuildIndex();
		for (const v of this.views()) v.applySettings();
	}
}
