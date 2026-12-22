// Builds the questionnaires file from a CSV export of the form responses.
// Usage: npm run import -- responses.csv     writes data/questionnaires.json
//        npm run import -- --sample          rebuilds sample/questionnaires.json
// Column names, the deadline and exceptions are in config.json, under "import".
// The list of races and candidates is in data/races.json.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { sameName } from "../src/ballot.ts";

// RFC 4180 CSV: quoted fields can hold commas, line breaks and doubled quotes.
export function parseCsv(text) {
	const rows = [];
	let row = [],
		field = "",
		quoted = false;
	const t = text.replace(/^\uFEFF/, "");
	for (let i = 0; i < t.length; i++) {
		const c = t[i];
		if (quoted) {
			if (c !== '"') field += c;
			else if (t[i + 1] === '"') {
				field += '"';
				i++;
			} else quoted = false;
		} else if (c === '"') quoted = true;
		else if (c === ",") {
			row.push(field);
			field = "";
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && t[i + 1] === "\n") i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else field += c;
	}
	if (quoted) throw new Error("The CSV ends inside a quoted answer. Export it again.");
	if (field || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter((r) => r.some((f) => f.trim()));
}

// A timestamp as wall-clock time, so results don't depend on this computer's time zone.
// Reads 12/14/2026 22:06:00, 2026/12/14 10:06:00 PM CST and 2026-12-14 22:06.
export function parseTime(s, dateOrder = "MDY") {
	const m = String(s)
		.trim()
		.match(
			/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?/i,
		);
	if (!m) throw new Error(`Can't read the date "${s}".`);
	const [a, b, c] = [m[1], m[2], m[3]].map(Number);
	const [y, mo, d] = m[1].length === 4 ? [a, b, c] : dateOrder === "DMY" ? [c, b, a] : [c, a, b];
	let h = Number(m[4]);
	if (m[7]) h = (h % 12) + (/p/i.test(m[7]) ? 12 : 0);
	if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > 31)
		throw new Error(`Can't read the date "${s}". Check "dateOrder" in config.json.`);
	return Date.UTC(y, mo - 1, d, h, Number(m[5]), Number(m[6] ?? 0));
}

const showTime = (t) =>
	new Date(t).toLocaleString("en-US", {
		timeZone: "UTC",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});
const CONTACT = /e-?mail|phone/i;

export function build(rows, races, cfg, generated = "") {
	const head = rows[0].map((h) => h.trim());
	const col = (name) => {
		const i = head.indexOf(name);
		if (i < 0)
			throw new Error(
				`No column named "${name}". The columns are:\n  ${head.join("\n  ")}\nFix the names under "import" in config.json.`,
			);
		return i;
	};
	const [timeCol, nameCol, raceCol] = [cfg.timestampColumn, cfg.nameColumn, cfg.raceColumn].map(
		col,
	);
	// Contact details never reach the app: columns on the exclude list, and any short
	// column header that mentions email or phone.
	const leftOut = head.filter(
		(h, i) =>
			i !== nameCol &&
			i !== raceCol &&
			(cfg.excludeColumns.includes(h) || (h.length < 60 && CONTACT.test(h))),
	);

	const questions = [];
	head.forEach((h, i) => {
		if ([timeCol, nameCol, raceCol].includes(i) || leftOut.includes(h) || !h) return;
		// Google Forms exports each row of a grid question as "Question [Row]".
		const grid = h.match(/^(.*\S)\s*\[(.*)\]$/s);
		const stem = grid ? grid[1] : h;
		const num = stem.match(/^(\d+[a-z]?)[).]\s+/i);
		const text = num ? stem.slice(num[0].length) : stem;
		questions.push({
			col: i,
			num: num?.[1] ?? "",
			text,
			label: grid ? grid[2] : text,
			kind: grid ? "choice" : "text",
		});
	});

	const low = (s) => String(s).trim().toLowerCase();
	const findRace = (v) =>
		races.find((r) => [r.id, r.name, r.short].some((x) => low(x) === low(v))) ??
		races.find((r) => r.id === v.match(/\d+/)?.[0]);
	const deadline = cfg.deadline ? parseTime(cfg.deadline) : Infinity;
	const problems = [],
		latest = new Map();
	for (const r of rows.slice(1)) {
		const name = (r[nameCol] ?? "").trim();
		if (cfg.ignoreNames.some((n) => low(n) === low(name))) continue;
		const race = findRace(r[raceCol] ?? "");
		const fits = race?.candidates.filter((c) => c.name === name || sameName(c.name, name)) ?? [];
		if (fits.length !== 1) {
			problems.push(
				`${name || "(no name)"}, ${r[raceCol]}: ${!race ? "no such race" : fits.length ? "fits more than one candidate" : "not on the candidate list"}`,
			);
			continue;
		}
		// The latest submission wins, but the first one decides whether it was late.
		const time = parseTime(r[timeCol], cfg.dateOrder),
			key = `${race.id}|${fits[0].name}`,
			prev = latest.get(key);
		const first = Math.min(time, prev?.first ?? time);
		latest.set(key, prev && prev.time > time ? { ...prev, first } : { time, first, row: r });
	}
	if (problems.length)
		throw new Error(
			`These responses don't match data/races.json:\n  ${problems.join("\n  ")}\nFix the names there, or add test entries to "ignoreNames" in config.json.`,
		);

	const out = races.map((race) => ({
		id: race.id,
		name: race.name,
		short: race.short,
		candidates: race.candidates
			.map((c) => {
				const s = latest.get(`${race.id}|${c.name}`);
				const base = { name: c.name, incumbent: !!c.incumbent, responded: !!s };
				if (!s) return base;
				const extra = cfg.lateExceptions.find((e) => e.race === race.id && e.name === c.name);
				return {
					...base,
					submitted: showTime(s.time),
					late: s.first >= (extra ? parseTime(extra.until) : deadline),
					answers: Object.fromEntries(questions.map((q) => [q.col, (s.row[q.col] ?? "").trim()])),
				};
			})
			.sort((a, b) => b.incumbent - a.incumbent || b.responded - a.responded),
	}));
	return { data: { generated, questions, races: out }, leftOut, responses: latest.size };
}

export function checkRaces(races) {
	const ids = new Set();
	for (const r of races) {
		if (!/^[a-z0-9-]{1,60}$/.test(r.id))
			throw new Error(`Race id "${r.id}" can only have lowercase letters, numbers and hyphens.`);
		if (ids.has(r.id)) throw new Error(`Two races have the id "${r.id}".`);
		ids.add(r.id);
		if (!r.name || !r.short || !r.candidates?.length)
			throw new Error(`Race "${r.id}" needs a name, a short name and candidates.`);
		if (new Set(r.candidates.map((c) => c.name)).size !== r.candidates.length)
			throw new Error(`Race "${r.id}" lists the same candidate twice.`);
	}
	return races;
}

function main() {
	const root = new URL("../", import.meta.url);
	const arg = process.argv[2];
	if (!arg) throw new Error("Usage: npm run import -- responses.csv");
	const dir = arg === "--sample" ? "sample/" : "data/";
	const racesFile = new URL(dir + "races.json", root);
	if (!existsSync(racesFile))
		throw new Error(
			"data/races.json doesn't exist yet. Copy sample/races.json there and list your own candidates.",
		);
	const csv = arg === "--sample" ? new URL("sample/responses.csv", root) : arg;
	const cfg = JSON.parse(readFileSync(new URL("config.json", root), "utf8")).import;
	const races = checkRaces(JSON.parse(readFileSync(racesFile, "utf8")));
	const now =
		arg === "--sample"
			? "Dec 20, 2026"
			: new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
	const { data, leftOut, responses } = build(parseCsv(readFileSync(csv, "utf8")), races, cfg, now);
	writeFileSync(
		new URL(dir + "questionnaires.json", root),
		JSON.stringify(data, null, "\t") + "\n",
	);
	console.log(
		`${responses} responses in ${races.length} races, ${data.questions.length} question columns.`,
	);
	console.log(`Left out: ${leftOut.join(", ") || "no columns"}.`);
	const contact = data.races
		.flatMap((r) => r.candidates)
		.filter((c) => /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(Object.values(c.answers ?? {}).join(" ")));
	if (contact.length)
		console.log(
			`Check these answers, which contain an email address: ${contact.map((c) => c.name).join(", ")}.`,
		);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		main();
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
