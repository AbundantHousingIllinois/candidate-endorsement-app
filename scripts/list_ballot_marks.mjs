// Lists who gets a ballot status mark, and near-misses to check by hand.
// Usage: npm run ballot -- backup.json          your candidates, from a backup you downloaded
//        npm run ballot -- backup.json --all    every candidate, not only those who can be endorsed
//        npm run ballot                         the sample
import { existsSync, readFileSync } from "node:fs";
import { ballotMarks } from "../src/ballot.ts";

const root = new URL("../", import.meta.url);
const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
const dir = file ? "data/" : "sample/";
const read = (f) => JSON.parse(readFileSync(new URL(f, root), "utf8"));
if (!existsSync(new URL(dir + "ballot_status.json", root))) {
	console.log(`No ${dir}ballot_status.json, so nobody gets a mark.`);
	process.exit();
}
const backup = file && JSON.parse(readFileSync(file, "utf8"));
const status = read(dir + "ballot_status.json");
const all =
	process.argv.includes("--all") || !(backup?.settings ?? read("config.json")).requireQuestionnaire;
const races = (backup?.questionnaires ?? read("sample/questionnaires.json")).races.map((r) => ({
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
