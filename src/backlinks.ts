import { basename, folderOf } from "./graph";

/** Wikilink for a note id, e.g. "Projects/Foo.md" -> "[[Projects/Foo]]". */
export function linkText(id: string): string {
	return `[[${id.replace(/\.md$/i, "")}]]`;
}

const HEADING = /^(#{1,6})\s+Backlinks\s*$/i;

/** Resolves a link path such as "Foo" or "Projects/Foo" to a note id, or null if there is no such note. */
export type LinkResolver = (linkpath: string) => string | null;

const exactPath: LinkResolver = (linkpath) => (/\.[^./]+$/.test(linkpath) ? linkpath : `${linkpath}.md`);

/** For each line, whether it belongs to a fenced code block (fences included). */
function codeLines(lines: string[]): boolean[] {
	let fence = "";
	return lines.map((line) => {
		const m = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
		if (!fence) {
			if (!m || (m[1][0] === "`" && m[2].includes("`"))) return false;
			fence = m[1];
		} else if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = "";
		return true;
	});
}

function hasLink(lines: string[], code: boolean[], id: string, resolve: LinkResolver): boolean {
	const bare = (path: string) => path.replace(/\.md$/i, "");
	return lines.some((line, i) => {
		if (code[i]) return false;
		for (const m of line.matchAll(/\[\[([^\]|#]+)[^\]]*\]\]/g)) {
			const linkpath = m[1].trim();
			if (bare(resolve(linkpath) ?? linkpath) === bare(id)) return true;
		}
		return false;
	});
}

/**
 * Insert `[[sourceId]]` into the target note's `# Backlinks` section: at the
 * end of the section if it exists, otherwise in a new section appended at the
 * end of the document. Idempotent: an existing link leaves content unchanged.
 */
export function insertBacklink(content: string, sourceId: string, resolve: LinkResolver = exactPath): string {
	const lines = content.split("\n");
	const code = codeLines(lines);
	if (hasLink(lines, code, sourceId, resolve)) return content;
	const link = linkText(sourceId);
	const headingIdx = lines.findIndex((line, i) => !code[i] && HEADING.test(line));
	if (headingIdx >= 0) {
		const headingLevel = lines[headingIdx].match(HEADING)![1].length;
		// End of section: just before the next heading of the same or higher level, else EOF.
		let end = lines.length;
		for (let i = headingIdx + 1; i < lines.length; i++) {
			const m = code[i] ? null : lines[i].match(/^(#{1,6})\s+\S/);
			if (m && m[1].length <= headingLevel) {
				end = i;
				break;
			}
		}
		const before = lines.slice(0, end).join("\n");
		const after = lines.slice(end).join("\n").trimEnd();
		const section = before.replace(/\s+$/, "");
		return after ? `${section}\n\n${link}\n\n${after}\n` : `${section}\n\n${link}\n`;
	}
	const body = content.replace(/\s+$/, "");
	return `${body ? `${body}\n\n` : ""}# Backlinks\n\n${link}\n`;
}

/** A safe note name from free text: no extension, no characters that break paths or wikilinks, no outer dots. */
export function sanitizeName(raw: string): string {
	const name = raw
		.trim()
		.replace(/\.md$/i, "")
		.replace(/[/\\:#^|[\]]/g, "-")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^\.+|\.+$/g, "")
		.trim();
	return name || "Untitled";
}

/** Path for a new note named `raw` in `folder`; ` 2`, ` 3`, … if taken. */
export function uniqueNotePath(folder: string, raw: string, exists: (path: string) => boolean): string {
	const base = sanitizeName(raw);
	const join = (name: string) => (folder ? `${folder}/${name}.md` : `${name}.md`);
	if (!exists(join(base))) return join(base);
	for (let i = 2; ; i++) {
		const candidate = join(`${base} ${i}`);
		if (!exists(candidate)) return candidate;
	}
}

/** Content of a freshly created note: just the parent as a backlink (the file name is the title). */
export function newNoteContent(sourceId: string): string {
	return insertBacklink("", sourceId);
}

export { folderOf, basename };
