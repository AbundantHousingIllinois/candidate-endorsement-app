// Rebuilds sample/questionnaires.json from sample/responses.csv and sample/races.json.
import { readFileSync, writeFileSync } from "node:fs";
import { build, guessMapping, parseCsv } from "../src/importer.ts";

const at = (f) => new URL("../sample/" + f, import.meta.url);
const rows = parseCsv(readFileSync(at("responses.csv"), "utf8"));
const { data, problems } = build(
	rows,
	JSON.parse(readFileSync(at("races.json"), "utf8")),
	{
		...guessMapping(rows[0]),
		deadline: "2026-12-18 00:00",
		lateExceptions: [{ race: "3", name: "Reed Marsh", until: "2026-12-19 00:00" }],
		matches: { "1|Test": "" },
	},
	"Dec 20, 2026",
);
if (problems.length) throw new Error(JSON.stringify(problems));
writeFileSync(at("questionnaires.json"), JSON.stringify(data, null, "\t") + "\n");
