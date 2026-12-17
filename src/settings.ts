import { App, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_FILTERS, type Filters } from "./graph";
import type { Lay } from "./layout";
import type { Mode } from "./renderer";
import type MiniGraphPlugin from "./main";

export interface MiniGraphSettings {
	mode: Mode;
	depth: 1 | 2;
	lay: Lay;
	filters: Filters;
	maxL1: number;
	maxL2: number;
	dailyFolder: string;
	dailyPattern: string;
	showList: boolean;
	spin: boolean;
	spinSpeed: number;
	opened: boolean;
}

export const DEFAULT_SETTINGS: MiniGraphSettings = {
	mode: "2d",
	depth: 1,
	lay: "split",
	filters: { ...DEFAULT_FILTERS },
	maxL1: 40,
	maxL2: 45,
	dailyFolder: "",
	dailyPattern: "^\\d{4}-\\d{2}-\\d{2}$",
	showList: true,
	spin: true,
	spinSpeed: 5,
	opened: false,
};

export const FILTER_LABELS: [keyof Filters, string][] = [
	["out", "Outgoing"],
	["back", "Backlinks"],
	["unresolved", "Unresolved"],
	["daily", "Daily notes"],
	["attachments", "Attachments"],
	["side", "Links between neighbours"],
	["labels", "All labels"],
];

export class MiniGraphSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: MiniGraphPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		const save = async () => {
			await this.plugin.saveSettings();
		};
		containerEl.empty();

		new Setting(containerEl).setName("Defaults for new panes").setHeading();
		new Setting(containerEl).setName("View").addDropdown((d) =>
			d
				.addOptions({ "2d": "2D", "3d": "3D" })
				.setValue(s.mode)
				.onChange(async (v) => {
					s.mode = v as Mode;
					await save();
				}),
		);
		new Setting(containerEl)
			.setName("Depth")
			.setDesc("1 shows direct links only; 2 also shows the notes they link with.")
			.addDropdown((d) =>
				d
					.addOptions({ "1": "1", "2": "2" })
					.setValue(String(s.depth))
					.onChange(async (v) => {
						s.depth = v === "2" ? 2 : 1;
						await save();
					}),
			);
		new Setting(containerEl)
			.setName("Layout")
			.setDesc("Split puts outgoing links on the right and backlinks on the left; ring spreads all neighbours evenly.")
			.addDropdown((d) =>
				d
					.addOptions({ split: "Split", ring: "Ring" })
					.setValue(s.lay)
					.onChange(async (v) => {
						s.lay = v as Lay;
						await save();
					}),
			);
		new Setting(containerEl)
			.setName("Spin in 3D")
			.setDesc("Slowly rotate the 3D view. Always off when the system asks for reduced motion.")
			.addToggle((t) =>
				t.setValue(s.spin).onChange(async (v) => {
					s.spin = v;
					await save();
				}),
			);
		new Setting(containerEl)
			.setName("Spin speed")
			.setDesc("Rotation speed of the 3D view, in degrees per second.")
			.addSlider((sl) =>
				sl
					.setLimits(1, 30, 1)
					.setValue(s.spinSpeed)
					.setDynamicTooltip()
					.onChange(async (v) => {
						s.spinSpeed = v;
						await save();
					}),
			)
			.addExtraButton((b) =>
				b
					.setIcon("rotate-ccw")
					.setTooltip("Reset to default")
					.onClick(async () => {
						s.spinSpeed = DEFAULT_SETTINGS.spinSpeed;
						await save();
						this.display();
					}),
			);

		new Setting(containerEl).setName("Default filters").setHeading();
		for (const [key, label] of FILTER_LABELS) {
			new Setting(containerEl).setName(label).addToggle((t) =>
				t.setValue(s.filters[key]).onChange(async (v) => {
					s.filters[key] = v;
					await save();
				}),
			);
		}

		new Setting(containerEl).setName("Graph").setHeading();
		const num = (name: string, desc: string, get: () => number, set: (n: number) => void) =>
			new Setting(containerEl)
				.setName(name)
				.setDesc(desc)
				.addText((t) => {
					t.inputEl.type = "number";
					t.inputEl.min = "1";
					t.setValue(String(get())).onChange(async (v) => {
						const n = parseInt(v, 10);
						if (Number.isFinite(n) && n > 0) {
							set(n);
							await save();
						}
					});
				});
		num("Max neighbours", "Most direct neighbours drawn; the rest are listed below the graph.", () => s.maxL1, (n) => (s.maxL1 = n));
		num("Max second-degree notes", "Most notes drawn at depth 2.", () => s.maxL2, (n) => (s.maxL2 = n));
		new Setting(containerEl)
			.setName("Show link lists")
			.setDesc("Outgoing links and backlinks as text below the graph.")
			.addToggle((t) =>
				t.setValue(s.showList).onChange(async (v) => {
					s.showList = v;
					await save();
				}),
			);

		new Setting(containerEl).setName("Daily notes").setHeading();
		new Setting(containerEl)
			.setName("Daily notes folder")
			.setDesc("Leave empty to use the folder of the core Daily notes plugin. If neither is set, daily notes are recognised by name.")
			.addText((t) =>
				t
					.setPlaceholder("Journal/Daily")
					.setValue(s.dailyFolder)
					.onChange(async (v) => {
						s.dailyFolder = v.trim();
						await save();
					}),
			);
		new Setting(containerEl)
			.setName("Daily note name pattern")
			.setDesc("Regular expression matched against the note name when no folder is known.")
			.addText((t) =>
				t
					.setPlaceholder(DEFAULT_SETTINGS.dailyPattern)
					.setValue(s.dailyPattern)
					.onChange(async (v) => {
						s.dailyPattern = v;
						await save();
					}),
			);
	}
}
