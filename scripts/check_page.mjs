// Fails if an inline script in one of the pages doesn't parse. A syntax error there
// leaves the app stuck on "Loading…" in every browser, and the Worker tests don't see it.
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const dir = mkdtempSync(join(tmpdir(), "page-check-"));
for (const name of ["page", "login", "setup"]) {
	const html = readFileSync(new URL(`../src/${name}.html`, import.meta.url), "utf8");
	const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
		(m) => m[1],
	);
	scripts.forEach((code, i) => {
		const file = join(dir, `${name}-${i}.mjs`);
		writeFileSync(file, code);
		execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
	});
	console.log(`${name}.html: ${scripts.length} script(s) parse OK`);
}
