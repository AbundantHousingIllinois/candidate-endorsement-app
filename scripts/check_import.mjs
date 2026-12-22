// Checks the import script on the sample responses and a few awkward inputs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build, parseCsv, parseTime } from "./import.mjs";

const read = (f) => readFileSync(new URL("../sample/" + f, import.meta.url), "utf8");
const cfg = {
	timestampColumn: "Timestamp",
	nameColumn: "Candidate name",
	raceColumn: "District",
	excludeColumns: [],
	dateOrder: "MDY",
	deadline: "2026-12-18 00:00",
	lateExceptions: [{ race: "3", name: "Reed Marsh", until: "2026-12-19 00:00" }],
	ignoreNames: ["test"],
};
const races = JSON.parse(read("races.json"));
const rows = parseCsv(read("responses.csv"));
const { data, leftOut, responses } = build(rows, races, cfg);
const who = (id, name) =>
	data.races.find((r) => r.id === id).candidates.find((c) => c.name === name);

assert.deepEqual(parseCsv('a,"b ""c"", d\ne"\r\nf,\r\n'), [
	["a", 'b "c", d\ne'],
	["f", ""],
]);
assert.throws(() => parseCsv('a,"b'));
assert.equal(parseTime("12/14/2026 22:06:00"), parseTime("2026/12/14 10:06:00 PM CST"));
assert.equal(parseTime("14/12/2026 0:06", "DMY"), parseTime("2026-12-14 12:06 AM"));
assert.throws(() => parseTime("14/12/2026 10:00", "MDY"));

assert.equal(responses, 7, "test row skipped, duplicate merged");
assert.deepEqual(
	leftOut,
	["Email Address"],
	"email column left out even when it isn't on the list",
);
assert.doesNotMatch(JSON.stringify(data), /@example\.com/);
assert.match(
	Object.values(who("2", "Juniper Hollowell").answers).join(),
	/Legalize small/,
	"latest submission wins",
);
assert.equal(who("3", "Reed Marsh").late, false, "exception honored");
assert.equal(who("3", "Willow Brooksong").late, true);
assert.equal(data.questions.filter((q) => q.kind === "choice").length, 4);
assert.throws(
	() => build([...rows, ["12/12/2026 1:00:00", "Someone Else", "1"]], races, cfg),
	/not on the candidate list/,
);
assert.throws(() => build(rows, races, { ...cfg, nameColumn: "Name" }), /No column named "Name"/);
console.log("import: OK");
