import esbuild from "esbuild";

await esbuild.build({
	entryPoints: ["dev/harness.ts"],
	bundle: true,
	format: "iife",
	target: "es2020",
	outfile: "dev/harness.js",
	logLevel: "info",
});
