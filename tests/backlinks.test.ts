import { describe, expect, it } from "vitest";
import { insertBacklink, linkText, newNoteContent, sanitizeName, uniqueNotePath } from "../src/backlinks";

describe("insertBacklink", () => {
	it("creates a # Backlinks section at the end when there is none", () => {
		expect(insertBacklink("# Note\n\nBody.\n", "Projects/Parent.md")).toBe("# Note\n\nBody.\n\n# Backlinks\n\n[[Projects/Parent]]\n");
		expect(insertBacklink("", "Parent.md")).toBe("# Backlinks\n\n[[Parent]]\n");
	});

	it("inserts at the end of an existing # Backlinks section", () => {
		const doc = "# Note\n\n# Backlinks\n\n[[Old]]\n\n# Details\n\nMore.\n";
		expect(insertBacklink(doc, "Parent.md")).toBe("# Note\n\n# Backlinks\n\n[[Old]]\n\n[[Parent]]\n\n# Details\n\nMore.\n");
	});

	it("appends after a trailing # Backlinks section", () => {
		expect(insertBacklink("# Note\n\n# Backlinks\n\n[[Old]]\n", "Parent.md")).toBe("# Note\n\n# Backlinks\n\n[[Old]]\n\n[[Parent]]\n");
	});

	it("accepts any heading level and case, stopping at a same-or-higher heading", () => {
		const doc = "## backlinks\n\n[[Old]]\n\n# Next\n";
		expect(insertBacklink(doc, "Parent.md")).toBe("## backlinks\n\n[[Old]]\n\n[[Parent]]\n\n# Next\n");
	});

	it("is idempotent", () => {
		const doc = "# Backlinks\n\n[[Parent]]\n";
		expect(insertBacklink(doc, "Parent.md")).toBe(doc);
		expect(insertBacklink("# Backlinks\n\n[[Folder/Parent|Parent]]\n", "Folder/Parent.md")).toBe("# Backlinks\n\n[[Folder/Parent|Parent]]\n");
	});

	it("recognises aliased, heading and short links through the resolver", () => {
		const resolve = (l: string) => (l === "Parent" || l === "Folder/Parent" ? "Folder/Parent.md" : null);
		for (const doc of ["[[Parent|P]]\n", "[[Parent#Intro]]\n", "[[Folder/Parent#Intro|P]]\n"]) expect(insertBacklink(doc, "Folder/Parent.md", resolve)).toBe(doc);
	});

	it("does not confuse a same-named note in another folder", () => {
		expect(insertBacklink("[[Parent]]\n", "Folder/Parent.md", () => "Other/Parent.md")).toContain("[[Folder/Parent]]");
	});

	it("recognises a link to a note that does not exist yet", () => {
		expect(insertBacklink("[[Ghost]]\n", "Ghost", () => null)).toBe("[[Ghost]]\n");
	});

	it("ignores headings and links inside code blocks", () => {
		expect(insertBacklink("```\n# Backlinks\n[[Parent]]\n```\n\nBody\n", "Parent.md")).toBe("```\n# Backlinks\n[[Parent]]\n```\n\nBody\n\n# Backlinks\n\n[[Parent]]\n");
		const doc = "# Backlinks\n\n```sh\n# install\nnpm i\n```\n";
		expect(insertBacklink(doc, "Parent.md")).toBe(`${doc}\n[[Parent]]\n`);
	});

	it("does not treat a deeper heading as the section end", () => {
		const doc = "# Backlinks\n\n### Sub\n\nText.\n";
		expect(insertBacklink(doc, "Parent.md")).toBe("# Backlinks\n\n### Sub\n\nText.\n\n[[Parent]]\n");
	});
});

describe("names", () => {
	it("sanitizes names", () => {
		expect(sanitizeName("  My Note.md  ")).toBe("My Note");
		expect(sanitizeName("a/b\\c")).toBe("a-b-c");
		expect(sanitizeName("a: b#c^d|e")).toBe("a- b-c-d-e");
		expect(sanitizeName("[draft]")).toBe("-draft-");
		expect(sanitizeName(".hidden")).toBe("hidden");
		expect(sanitizeName("")).toBe("Untitled");
		expect(sanitizeName("...")).toBe("Untitled");
	});

	it("builds unique paths in the parent's folder", () => {
		const taken = new Set(["Notes/Idea.md", "Notes/Idea 2.md"]);
		expect(uniqueNotePath("Notes", "Idea", (p) => taken.has(p))).toBe("Notes/Idea 3.md");
		expect(uniqueNotePath("", "Idea", () => false)).toBe("Idea.md");
	});

	it("creates new-note content with the parent as a backlink", () => {
		expect(newNoteContent("Projects/Parent.md")).toBe("# Backlinks\n\n[[Projects/Parent]]\n");
	});

	it("formats link text", () => {
		expect(linkText("Projects/Foo.md")).toBe("[[Projects/Foo]]");
		expect(linkText("Foo")).toBe("[[Foo]]");
	});
});
