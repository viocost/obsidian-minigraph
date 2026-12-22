import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
	class TFile {
		constructor(public path: string) {}
		get name() {
			return this.path.slice(this.path.lastIndexOf("/") + 1);
		}
		get extension() {
			return this.name.slice(this.name.lastIndexOf(".") + 1);
		}
		get basename() {
			return this.name.slice(0, this.name.lastIndexOf("."));
		}
	}
	return { TFile, notices: [] as string[] };
});

vi.mock("obsidian", () => ({
	TFile: h.TFile,
	Notice: class {
		constructor(text: string) {
			h.notices.push(text);
		}
	},
	ItemView: class {},
	PluginSettingTab: class {},
	Plugin: class {},
	Setting: class {},
	Menu: class {},
	Keymap: {},
	setIcon: () => {},
	debounce: (f: unknown) => f,
}));

import { MiniGraphView } from "../src/view";

const node = (id: string, exists = true) => ({ id, exists });

function setup(files: Record<string, string>) {
	const data = new Map(Object.entries(files));
	const handles = new Map([...data.keys()].map((p) => [p, new h.TFile(p)]));
	const view = Object.create(MiniGraphView.prototype);
	view.center = "Notes/Parent.md";
	view.plugin = { rebuildIndex: vi.fn() };
	view.navigate = vi.fn();
	view.app = {
		vault: {
			getAbstractFileByPath: (p: string) => handles.get(p) ?? null,
			process: async (f: { path: string }, fn: (s: string) => string) => void data.set(f.path, fn(data.get(f.path)!)),
			create: vi.fn(async (p: string, s: string) => void data.set(p, s)),
		},
		metadataCache: {
			getFirstLinkpathDest: (l: string) => [...handles.values()].find((f) => [f.path, f.path.replace(/\.md$/, ""), f.basename].includes(l)) ?? null,
		},
		workspace: { openLinkText: vi.fn(async () => {}) },
	};
	return { view, data };
}

beforeEach(() => void (h.notices.length = 0));

describe("dropping a link", () => {
	it("adds a backlink to a note", async () => {
		const { view, data } = setup({ "Notes/Parent.md": "", "B.md": "Body\n" });
		await view.dropLink(node("Notes/Parent.md"), node("B.md"), 0, 0);
		expect(data.get("B.md")).toBe("Body\n\n# Backlinks\n\n[[Notes/Parent]]\n");
	});

	it.each(["a.pdf", "a.png", "a.canvas"])("never touches %s", async (path) => {
		const { view, data } = setup({ "Notes/Parent.md": "", [path]: "raw" });
		await view.dropLink(node("Notes/Parent.md"), node(path), 0, 0);
		expect(data.get(path)).toBe("raw");
		expect(h.notices[0]).toContain("only notes");
	});

	it("explains a drop on a note that does not exist", async () => {
		const { view } = setup({ "Notes/Parent.md": "" });
		await view.dropLink(node("Notes/Parent.md"), node("Ghost", false), 0, 0);
		expect(h.notices[0]).toContain("doesn't exist yet");
	});
});

describe("naming a dropped link", () => {
	it("links an existing note instead of creating a copy", async () => {
		const { view, data } = setup({ "Notes/Parent.md": "", "Else/Idea.md": "" });
		await view.createOrLink(node("Notes/Parent.md"), "Idea");
		expect(data.get("Else/Idea.md")).toContain("[[Notes/Parent]]");
		expect(view.app.vault.create).not.toHaveBeenCalled();
	});

	it("creates a new note beside the source", async () => {
		const { view, data } = setup({ "Notes/Parent.md": "" });
		await view.createOrLink(node("Notes/Parent.md"), "Fresh #1");
		expect(data.get("Notes/Fresh -1.md")).toBe("# Backlinks\n\n[[Notes/Parent]]\n");
	});

	it("reports a failed creation", async () => {
		const { view } = setup({ "Notes/Parent.md": "" });
		vi.spyOn(console, "error").mockImplementation(() => {});
		view.app.vault.create.mockRejectedValue(new Error("bad name"));
		await view.createOrLink(node("Notes/Parent.md"), "x?");
		expect(h.notices[0]).toContain("bad name");
		expect(view.navigate).not.toHaveBeenCalled();
	});
});
