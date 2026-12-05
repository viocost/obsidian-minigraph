import { copyFileSync, existsSync, lstatSync, mkdirSync, rmSync, symlinkSync } from "fs";
import { join, resolve } from "path";

const vault = process.argv[2];
if (!vault) {
	console.error("Usage: npm run link -- <vault path>");
	process.exit(1);
}
const root = resolve(vault);
if (!existsSync(join(root, ".obsidian"))) {
	console.error(`${root} has no .obsidian folder; is it a vault?`);
	process.exit(1);
}
const files = ["main.js", "manifest.json", "styles.css"];
for (const f of files) {
	if (!existsSync(f)) {
		console.error(`${f} is missing; run npm run build first.`);
		process.exit(1);
	}
}
const dest = join(root, ".obsidian", "plugins", "mini-graph");
mkdirSync(dest, { recursive: true });
for (const f of files) {
	const src = resolve(f);
	const to = join(dest, f);
	if (existsSync(to) || isLink(to)) rmSync(to);
	try {
		symlinkSync(src, to);
		console.log(`linked ${to} -> ${src}`);
	} catch {
		copyFileSync(src, to);
		console.log(`copied ${src} -> ${to}`);
	}
}
console.log("Enable Mini Graph in Settings → Community plugins (reload Obsidian if it was running).");

function isLink(p) {
	try {
		return lstatSync(p).isSymbolicLink();
	} catch {
		return false;
	}
}
