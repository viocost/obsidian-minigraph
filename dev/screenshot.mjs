import { chromium } from "playwright-core";
import { mkdirSync } from "fs";
import { resolve } from "path";
import { pathToFileURL } from "url";

const exe = process.env.CHROMIUM ?? "/usr/bin/chromium";
const page_ = pathToFileURL(resolve("dev/harness.html")).href;
const shots = [
	["2d-depth1", "depth=1"],
	["2d-depth2", "depth=2"],
	["2d-ring-depth2", "depth=2&lay=ring"],
	["3d-depth1", "mode=3d"],
	["3d-depth2", "mode=3d&depth=2"],
	["2d-hover", "depth=2&hover=Obsidian.md"],
	["2d-light", "depth=2&theme=light"],
	["hub-note", "center=Obsidian.md&depth=2&labels=1"],
];

mkdirSync("dev/shots", { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 380, height: 680 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
for (const [name, qs] of shots) {
	await page.goto(`${page_}?${qs}`);
	await page.waitForTimeout(1500);
	await page.screenshot({ path: `dev/shots/${name}.png` });
}
await page.goto(`${page_}?depth=2`);
await page.waitForTimeout(800);
const box = await page.locator("#graph").boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120);
await page.waitForTimeout(1200);
await page.screenshot({ path: "dev/shots/2d-zoomed.png" });
const idle = await page.evaluate(() => new Promise((res) => {
	let n = 0;
	const orig = window.requestAnimationFrame;
	window.requestAnimationFrame = (cb) => { n++; return orig(cb); };
	window.mg.wake();
	setTimeout(() => res(n), 1500);
}));
console.log("rAF calls in 1.5s after settle+wake:", idle);
await page.goto(`${page_}?mode=3d`);
await page.waitForTimeout(800);
const drag = async (button, mods = []) => {
	const before = await page.evaluate(() => ({ ...window.mg.S }));
	const g = await page.locator("#graph").boundingBox();
	const x = g.x + 30, y = g.y + 30;
	for (const m of mods) await page.keyboard.down(m);
	await page.mouse.move(x, y);
	await page.mouse.down({ button });
	await page.mouse.move(x + 60, y + 40, { steps: 6 });
	await page.mouse.up({ button });
	for (const m of mods) await page.keyboard.up(m);
	const after = await page.evaluate(() => ({ ...window.mg.S }));
	return { dOx: Math.round(after.ox - before.ox), dYaw: +(after.yaw - before.yaw).toFixed(2) };
};
console.log("3D left drag:", JSON.stringify(await drag("left")));
console.log("3D right drag:", JSON.stringify(await drag("right")));
console.log("3D shift+left drag:", JSON.stringify(await drag("left", ["Shift"])));
await browser.close();
console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
