// Lists who gets a ballot status mark, and near-misses to check by hand.
// Usage: npm run ballot          candidates who can be endorsed now
//        npm run ballot -- --all  every candidate
import { existsSync, readFileSync } from "node:fs";
import { ballotMarks } from "../src/ballot.ts";

const root = new URL("../", import.meta.url);
const dir = existsSync(new URL("data/questionnaires.json", root)) ? "data/" : "sample/";
const read = (f) => JSON.parse(readFileSync(new URL(f, root), "utf8"));
if (!existsSync(new URL(dir + "ballot_status.json", root))) {
	console.log(`No ${dir}ballot_status.json, so nobody gets a mark.`);
	process.exit();
}
const status = read(dir + "ballot_status.json");
const all = process.argv.includes("--all") || !read("config.json").app.requireQuestionnaire;
const races = read(dir + "questionnaires.json").races.map((r) => ({
	...r,
	candidates: r.candidates.map((c) => ({ ...c, eligible: all || c.responded })),
}));

const marks = ballotMarks(races, status);
console.log(`Marked (from ${dir}, as of ${status.asOf}):`);
for (const [race, list] of Object.entries(marks))
	for (const m of list)
		console.log(`  ${race}: ${m.status === "off" ? "†" : "*"} ${m.name}: ${m.note}`);

const words = (s) =>
	s
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.split(/[^a-z]+/)
		.filter((t) => t.length > 2);
console.log("Not marked, but shares a name with an entry in the same race (check by hand):");
let near = 0;
for (const r of races) {
	for (const c of r.candidates) {
		if (!c.eligible || marks[r.id]?.some((m) => m.name === c.name)) continue;
		for (const e of [...status.challenged, ...status.offBallot]) {
			if (e.race !== r.id || !words(e.name).some((t) => words(c.name).includes(t))) continue;
			near++;
			console.log(`  ${r.id}: ${c.name} / ${e.name}`);
		}
	}
}
if (!near) console.log("  none");
