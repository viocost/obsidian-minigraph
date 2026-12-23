// Drives drag gestures against the harness in headless Chromium and checks what each one does.
import { chromium } from "playwright-core";
import { resolve } from "path";
import { pathToFileURL } from "url";
import "./build-harness.mjs";

const url = pathToFileURL(resolve("dev/harness.html")).href;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", headless: true, args: ["--no-sandbox"] });

async function drag({ mode = "2d", shift = false, step = 8, from = "node", to = "empty", spin = 0 }) {
	const page = await browser.newPage({ viewport: { width: 380, height: 680 } });
	const errors = [];
	page.on("pageerror", (e) => errors.push(String(e)));
	await page.goto(`${url}?mode=${mode}&spin=${spin}`);
	await page.waitForTimeout(1500);
	const pts = await page.evaluate(() => {
		const r = window.mg.canvas.getBoundingClientRect();
		const [a, b] = [...window.mg.graph.nodes.values()].filter((n) => n.lvl === 1 && n.exists).map((n) => ({ id: n.id, x: window.mg.D.get(n.id).sx + r.left, y: window.mg.D.get(n.id).sy + r.top }));
		return { a, b, corner: { x: r.left + 12, y: r.top + 12 } };
	});
	const start = from === "node" ? pts.a : pts.corner;
	const end = to === "node" ? pts.b : { x: start.x + 29, y: start.y + 38 };
	const state = () => page.evaluate(() => ({ ox: window.mg.S.ox, yaw: window.mg.S.yaw, link: !!window.mg.linkDrag }));
	if (shift) await page.keyboard.down("Shift");
	await page.mouse.move(start.x, start.y);
	const before = await state();
	await page.mouse.down();
	await page.mouse.move(start.x, start.y);
	const n = Math.ceil(Math.hypot(end.x - start.x, end.y - start.y) / step);
	await page.mouse.move(end.x, end.y, { steps: n });
	const held = await state();
	await page.waitForTimeout(spin ? 700 : 0);
	const after = await state();
	await page.mouse.up();
	const status = await page.textContent("#status");
	await page.close();
	return { link: held.link, panned: Math.abs(held.ox - before.ox) > 5, orbited: Math.abs(held.yaw - before.yaw) > 0.05, still: Math.abs(after.yaw - held.yaw) < 0.001, status, target: pts.b.id, errors };
}

const linked = (r) => r.link && !r.panned && !r.orbited && r.status.startsWith("dropped");
const cases = [
	...[1, 2, 5, 12].map((step) => [`shift-drag from node, ${step}px moves: links`, { shift: true, step }, linked]),
	["shift-drag node to node: links that node", { shift: true, to: "node" }, (r) => linked(r) && r.status.endsWith(` on ${r.target}`)],
	["plain drag from node: pans", {}, (r) => !r.link && r.panned && !r.status.startsWith("dropped")],
	["shift-drag from empty space: pans", { shift: true, from: "empty" }, (r) => !r.link && r.panned],
	["3D plain drag from node: orbits", { mode: "3d" }, (r) => !r.link && r.orbited],
	["3D shift-drag from empty space: pans", { mode: "3d", shift: true, from: "empty" }, (r) => !r.link && r.panned && !r.orbited],
	["3D shift-drag from node: links, spin paused", { mode: "3d", shift: true, spin: 1 }, (r) => r.link && !r.panned && r.still && r.status.startsWith("dropped")],
];
let failed = 0;
for (let i = 0; i < cases.length; i += 4) {
	await Promise.all(
		cases.slice(i, i + 4).map(async ([name, opts, ok]) => {
			const r = await drag(opts);
			const pass = ok(r) && !r.errors.length;
			if (!pass) failed++;
			console.log(pass ? "ok  " : "FAIL", name, pass ? "" : JSON.stringify(r));
		}),
	);
}

{
	const page = await browser.newPage({ viewport: { width: 380, height: 700 } });
	await page.goto(url);
	await page.waitForTimeout(300);
	const size = () =>
		page.evaluate(() => {
			const l = document.getElementById("list");
			const p = document.querySelector(".pane");
			const inner = p.clientHeight - parseFloat(getComputedStyle(p).paddingTop) - parseFloat(getComputedStyle(p).paddingBottom);
			l.scrollTop = 30;
			return { list: l.offsetHeight, graph: document.getElementById("graph").offsetHeight, inner, scrolled: l.scrollTop, fits: p.scrollHeight <= p.clientHeight };
		});
	const pull = async (dy) => {
		const b = await page.locator("#handle").boundingBox();
		await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
		await page.mouse.down();
		await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + dy, { steps: 8 });
		await page.mouse.up();
		return size();
	};
	const check = (name, pass, r) => {
		if (!pass) failed++;
		console.log(pass ? "ok  " : "FAIL", name, pass ? "" : JSON.stringify(r));
	};
	const start = await size();
	check("list: at most a fifth by default, and scrolls", start.list <= start.inner / 5 + 1 && start.scrolled > 0, start);
	const up = await pull(-80);
	check("list: dragging the bar up grows it by that much", Math.abs(up.list - start.list - 80) <= 2 && up.fits, up);
	const far = await pull(-600);
	check("list: always leaves room for the graph", far.graph >= 119 && far.fits, far);
	const down = await pull(600);
	check("list: never collapses, still scrolls", Math.abs(down.list - 48) <= 1 && down.scrolled > 0, down);
	await page.locator("#handle").dblclick();
	const reset = await size();
	check("list: double-click resets", reset.list === start.list, reset);
	await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
