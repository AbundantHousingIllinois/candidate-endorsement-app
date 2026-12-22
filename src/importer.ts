// Turns a CSV of form responses into the questionnaires the app shows.
// The setup page and the tests both use this file.
import { sameName } from "./ballot.ts";
import type { Questionnaires } from "./data.ts";

export interface Roster {
	id: string;
	name: string;
	short: string;
	candidates: { name: string; incumbent: boolean }[];
}
export interface Mapping {
	timestampColumn: string | null;
	nameColumn: string;
	raceColumn: string;
	/** For forms that ask "House or Senate?" and the district number separately. */
	officeColumn: string | null;
	excludeColumns: string[];
	/** Private-looking columns the editor chose to show anyway. */
	showColumns?: string[];
	dateOrder: "MDY" | "DMY";
	deadline: string | null;
	lateExceptions?: { race: string; name: string; until: string }[];
	/** For names that don't match: "race text|name" to a candidate's name, or "" to skip the row. */
	matches: Record<string, string>;
}
export interface Problem {
	key: string;
	name: string;
	race: string;
	why: string;
	raceId: string | null;
}

// RFC 4180 CSV: quoted fields can hold commas, line breaks and doubled quotes.
export function parseCsv(text: string, comma = ","): string[][] {
	const rows: string[][] = [];
	let row: string[] = [],
		field = "",
		quoted = false;
	// Browsers turn Windows line breaks into plain ones, and column names have to match.
	const t = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	for (let i = 0; i < t.length; i++) {
		const c = t[i];
		if (quoted) {
			if (c !== '"') field += c;
			else if (t[i + 1] === '"') {
				field += '"';
				i++;
			} else {
				quoted = false;
				// "Bob" Smith: text after the closing quote means these were ordinary quote marks.
				let j = i + 1;
				while (t[j] === " ") j++;
				if (j < t.length && t[j] !== comma && t[j] !== "\n" && t[j] !== "\r") field = `"${field}"`;
			}
		} else if (c === '"' && !field.trim()) {
			// Only a quote at the start of a field is CSV quoting. Robert "Bob" Smith keeps his.
			quoted = true;
			field = "";
		} else if (c === comma) {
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

// Splits on commas, semicolons or tabs: whichever gives the most rows the same width as the
// first one. Questions can contain any of them, so counting in the first row isn't enough.
export function readTable(text: string): string[][] {
	let best: string[][] | null = null,
		bestScore = 0,
		problem: unknown;
	for (const mark of [",", ";", "\t"].filter((x) => x === "," || text.includes(x))) {
		try {
			const rows = parseCsv(text, mark);
			const width = rows[0]?.length ?? 0;
			const even = rows.filter((r) => r.length === width).length / (rows.length || 1);
			const score = width > 1 ? even + width / 1e6 : 0;
			if (!best || score > bestScore) [best, bestScore] = [rows, score];
		} catch (e) {
			problem ??= e;
		}
	}
	// Only one column, and commas didn't work: the file is damaged, so say why.
	if (!best || (!bestScore && problem)) throw problem;
	return best;
}

// A timestamp as wall-clock time, so results don't depend on this computer's time zone.
// Reads 12/14/2026 22:06:00, 2026/12/14 10:06:00 PM CST, 2026-12-14T22:06 and 12/14/2026.
export function parseTime(s: string, dateOrder = "MDY"): number {
	const m = String(s)
		.trim()
		.match(
			/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AP]M)?)?/i,
		);
	if (!m) throw new Error(`Can't read the date "${s}".`);
	const [a, b, c] = [m[1], m[2], m[3]].map(Number);
	const year = m[3].length === 2 ? 2000 + c : c;
	const [y, mo, d] =
		m[1].length === 4 ? [a, b, c] : dateOrder === "DMY" ? [year, b, a] : [year, a, b];
	let h = Number(m[4] ?? 0);
	if (m[7]) h = (h % 12) + (/p/i.test(m[7]) ? 12 : 0);
	if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > 31)
		throw new Error(`Can't read the date "${s}". Check the date order.`);
	return Date.UTC(y, mo - 1, d, h, Number(m[5] ?? 0), Number(m[6] ?? 0));
}

const showTime = (t: number) =>
	new Date(t).toLocaleString("en-US", {
		timeZone: "UTC",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});
const low = (s: string) =>
	String(s ?? "")
		.trim()
		.toLowerCase();
// "Address (not published)" asks for contact details. "How would you address homelessness?"
// doesn't. Editors can overrule either guess, and the setup page points out both.
const POLICY =
	/\b(how|to|would|will|should|could|can|must|that|helps?|we|you|they)\b(.{0,80}\s|\s)(?<!\b(your|their|my|our|the|this|an?|and|or|name|mailing|home|street|postal|residential|e-?mail|office|campaign)\s)address(?=\s+[a-z])(?!\s+(line|for|of|is|where|when|and|or|in|at|on|if)\b)/i;
export const contactColumn = (header: string) => {
	const h = header.trim().replace(/^\d+[a-z]?[).]\s*/i, "");
	return (
		/\b(phone|cell|mobile) number/i.test(h) ||
		(h.length < 60 && /e-?mail|phone/i.test(h)) ||
		/^(your |the |candidate |campaign )*(cell|mobile)[:?*]*$/i.test(h) ||
		/\baddress(es)?\b/i.test(h.replace(POLICY, ""))
	);
};
// A whole answer that's a street address: "1200 N Clark St, Apt 2" or "55 W Lake".
const isStreet = (v: string) =>
	(/^\d{1,6}[a-z]?\s+([nsew]\.?\s+)?([\w.'-]+\s+){1,4}(st|street|ave?|avenue|r(oa)?d|dr(ive)?|blvd|boulevard|ln|lane|ct|court|pl(ace)?|way|ter(race)?|pkwy|parkway|hwy|highway|cir(cle)?)\b\.?(\s*,.*|\s+(#|apt|unit|suite|ste|fl|floor)\b.*|\s+.*\d{5})?$/i.test(
		v,
	) &&
		!/^\S+\s.*\b(a|an|any|every|each|on|in|of|per|the|and|or|to|units?|homes?)\b.*\b(st|street|ave|avenue|road|court|place|way)\b/i.test(
			v,
		)) ||
	/^\d{1,6}\s+[nsew]\.?\s+[\w.'-]+(\s*,.*)?$/i.test(v);
// "Ann Lee, 12 Oak St" counts too, but not a street named somewhere in a long answer.
const hasStreet = (v: string) =>
	v.length < 150 && (isStreet(v) || v.split(/[,;\n]/).some((x) => isStreet(x.trim())));
const contactValue = (v: string) =>
	v.length < 150 &&
	(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v) ||
		/^(\+?1[-. ]?)?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}(\s*(x|ext).*)?$/i.test(v) ||
		hasStreet(v));
/** Columns that look like contact details, by their heading or by most of their answers. */
export function privateColumns(rows: string[][], m: Mapping): string[] {
	const used = [m.nameColumn, m.raceColumn, m.officeColumn, m.timestampColumn];
	return rows[0]
		.map((h) => h.trim())
		.filter((h, i) => {
			if (!h || used.includes(h)) return false;
			const answers = rows
				.slice(1)
				.map((r) => (r[i] ?? "").trim())
				.filter(Boolean);
			return (
				contactColumn(h) ||
				(answers.length > 0 && answers.filter(contactValue).length * 2 >= answers.length)
			);
		});
}
/** The columns that won't show: ones the editor cleared, and private ones nobody ticked. */
export function leftOutColumns(rows: string[][], m: Mapping): string[] {
	const used = [m.nameColumn, m.raceColumn, m.officeColumn, m.timestampColumn];
	const hide = privateColumns(rows, m).filter((h) => !m.showColumns?.includes(h));
	return rows[0]
		.map((h) => h.trim())
		.filter((h) => h && !used.includes(h) && (m.excludeColumns.includes(h) || hide.includes(h)));
}

// A first guess at which column is which, for the setup page to show.
export function guessMapping(head: string[]): Mapping {
	const find = (...res: RegExp[]) => {
		for (const re of res) {
			const h = head.find((x) => x.length < 80 && re.test(x) && !contactColumn(x));
			if (h) return h;
		}
		return "";
	};
	const timestampColumn =
		find(/^timestamp$/i, /submi.*(date|time|at)|(date|time).*submi|end date|completed/i) || null;
	const nameColumn = find(/candidate.*name|^(full |your )?name$/i, /name/i);
	const raceColumn = find(
		/^(ward|district)\b/i,
		/^(ward|district|seat|office|race|position)\b/i,
		/ward|district|seat|office|race/i,
	);
	return {
		timestampColumn,
		nameColumn,
		raceColumn,
		officeColumn:
			(/ward|district/i.test(raceColumn) &&
				head.find(
					(h) =>
						h !== raceColumn &&
						h !== nameColumn &&
						h.length < 50 &&
						/\b(chamber|office)\b/i.test(h) &&
						!contactColumn(h),
				)) ||
			null,
		excludeColumns: head.filter((h) => contactColumn(h) && h !== nameColumn && h !== raceColumn),
		showColumns: [],
		dateOrder: "MDY",
		deadline: null,
		matches: {},
	};
}

// The only number in a race's name, with its letter if it has one: "2nd" is 2, "02A" is 2a.
const oneNumber = (v: string) => {
	const all = v.match(/\d+[a-z]*/gi);
	return all?.length === 1
		? low(all[0])
				.replace(/(st|nd|rd|th)$/, "")
				.replace(/^0+(?=\d)/, "")
		: null;
};
/** Names and races on one line, however they were typed. */
const tidy = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const BARE = /^\d+([a-z]|st|nd|rd|th)?$/i;
/** The race someone chose. "Senate" and "2" in separate columns make "Senate District 2". */
const raceText = (row: string[], race: number, office: number) => {
	const r = tidy(row[race]),
		o = office < 0 ? "" : tidy(row[office]);
	if (!o || low(r).includes(low(o))) return r;
	return [o, BARE.test(r) ? `District ${oneNumber(r)?.toUpperCase()}` : r].join(" ").trim();
};
// "1" and "1st" mean the same race as "1st District", but "Seat 1" and "District 1" may not.
const sameRace = (a: string, b: string) =>
	low(a) === low(b) ||
	([a, b].some((x) => BARE.test(x.trim())) &&
		oneNumber(a) !== null &&
		oneNumber(a) === oneNumber(b));
const only = <T>(list: T[]) => (list.length === 1 ? list[0] : undefined);
// "2" could be House or Senate District 2, so a bare number counts only when one race fits.
const byName = (races: Roster[], v: string) =>
	races.find((r) => low(r.name) === low(v)) ?? only(races.filter((r) => sameRace(r.name, v)));
function findRace(races: Roster[], v: string) {
	const n = oneNumber(v);
	return (
		byName(races, v) ??
		(BARE.test(v.trim())
			? undefined
			: (only(races.filter((r) => low(r.short) === low(v))) ??
				// "Ward 2" for "2nd District", unless another race has that number too.
				(n ? only(races.filter((r) => oneNumber(r.name) === n && r.id === n)) : undefined)))
	);
}

// The candidate list is one line per person: race, candidate, and "incumbent" if they are.
// Pasting from a spreadsheet (tabs) and typing commas both work. Races that were there
// before keep their id, so saved decisions stay with them. "renamed" holds the editor's own
// choices: an old id to a race's new name. "taken" are other ids that still have data.
export function parseRoster(
	text: string,
	before: Roster[] = [],
	renamed: Record<string, unknown> = {},
	taken: string[] = [],
): Roster[] {
	const races: Roster[] = [];
	// One line is one person, so a stray quote mark can't run on into the next line.
	const rows = text.split(/\r?\n/).map((line, i) => {
		if (line.includes("\t")) return line.split("\t");
		try {
			return parseCsv(line)[0] ?? [];
		} catch {
			throw new Error(`Line ${i + 1} has an opening quote mark without a closing one.`);
		}
	});
	let first = true;
	rows.forEach((row, i) => {
		const [race = "", name = "", inc = ""] = row.map((x) => x.trim());
		if (!race && !name) return;
		const heading = first;
		first = false;
		if (heading && /^(candidate|name|candidate name)$/i.test(name)) return;
		if (!race || !name) throw new Error(`Line ${i + 1} needs a race and a candidate.`);
		let r = byName(races, race);
		if (!r) {
			r = {
				id: "",
				name: race,
				short: race.match(/^\d+(st|nd|rd|th)\b/i)?.[0] ?? race,
				candidates: [],
			};
			races.push(r);
		}
		if (r.candidates.some((c) => low(c.name) === low(name)))
			throw new Error(`${name} is listed twice in ${race}.`);
		r.candidates.push({ name, incumbent: /^(y|yes|x|true|incumbent)$/i.test(inc) });
	});
	if (!races.length) throw new Error("List at least one candidate.");
	const ids = new Set([...before.map((r) => r.id), ...taken]);
	for (const r of races) {
		// Keep an old id only when the two names fit each other and nothing else. If "2nd" is
		// now a House and a Senate district, neither can claim its decision.
		const old = byName(before, r.name);
		if (old && byName(races, old.name) === r) {
			r.id = old.id;
			continue;
		}
		const base =
			oneNumber(r.name) ??
			(r.name
				.normalize("NFD")
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/^-|-$/g, "")
				.slice(0, 50) ||
				"race");
		r.id = base;
		for (let n = 2; ids.has(r.id); n++) r.id = `${base}-${n}`;
		ids.add(r.id);
	}
	for (const [old, name] of Object.entries(renamed)) {
		const r = races.find((x) => x.name === name);
		if (r && !before.some((x) => x.id === r.id) && !races.some((x) => x.id === old)) r.id = old;
	}
	const shorts = races.map((r) => r.short);
	for (const r of races) if (shorts.filter((x) => x === r.short).length > 1) r.short = r.name;
	return races.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

const cell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export const rosterText = (races: Roster[]) =>
	races
		.flatMap((r) =>
			r.candidates.map((c) =>
				[r.name, c.name, ...(c.incumbent ? ["incumbent"] : [])].map(cell).join(", "),
			),
		)
		.join("\n");

// A starting list made from the people who answered.
export function rosterFromRows(rows: string[][], m: Mapping, raceWord: string): string {
	const head = rows[0].map((h) => h.trim());
	const [n, r, o] = [m.nameColumn, m.raceColumn, m.officeColumn ?? ""].map((c) => head.indexOf(c));
	const found = rows
		.slice(1)
		.map((x) => [raceText(x, r, o), tidy(x[n])])
		.filter(([race, name]) => race && name);
	// People type the same race in different ways. Use the fullest one, and spell out bare numbers.
	const label = (race: string) => {
		const same = found.map((f) => f[0]).filter((x) => sameRace(x, race));
		const full = new Set(same.filter((x) => !BARE.test(x)).map(low));
		// With a separate chamber question, a bare number means it was left blank, so don't guess.
		const best =
			full.size > (m.officeColumn ? 0 : 1) ? race : same.sort((a, b) => b.length - a.length)[0];
		return BARE.test(best) && (full.size || !/(st|nd|rd|th)$/i.test(best))
			? `${raceWord[0].toUpperCase()}${raceWord.slice(1)} ${oneNumber(best)?.toUpperCase()}`
			: best;
	};
	const seen = new Set<string>();
	return found
		.map(([race, name]) => [label(race), name])
		.filter(([race, name]) => !seen.has(low(race + "|" + name)) && seen.add(low(race + "|" + name)))
		.sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true }))
		.map((x) => x.map(cell).join(", "))
		.join("\n");
}

export function build(rows: string[][], races: Roster[], cfg: Mapping, generated = "") {
	const head = (rows[0] ?? []).map((h) => h.trim());
	const col = (name: string) => {
		const i = head.indexOf(name);
		if (i < 0) throw new Error(`No column named "${name}".`);
		return i;
	};
	const nameCol = col(cfg.nameColumn),
		raceCol = col(cfg.raceColumn),
		officeCol = cfg.officeColumn ? col(cfg.officeColumn) : -1,
		timeCol = cfg.timestampColumn ? col(cfg.timestampColumn) : -1;

	const questions: Questionnaires["questions"] = [];
	const leftOut = leftOutColumns(rows, cfg);
	head.forEach((h, i) => {
		if ([timeCol, nameCol, raceCol, officeCol].includes(i) || !h) return;
		if (leftOut.includes(h)) return;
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
	if (!questions.length) throw new Error("There are no question columns left to show.");

	const deadline = cfg.deadline ? parseTime(cfg.deadline) : Infinity;
	const problems: Problem[] = [];
	const repeats = new Set<string>();
	const latest = new Map<string, { time: number; first: number; row: string[] }>();
	rows.slice(1).forEach((r, line) => {
		const name = tidy(r[nameCol]),
			asked = raceText(r, raceCol, officeCol);
		const key = `${asked}|${name}`;
		const chosen = Object.hasOwn(cfg.matches, key) ? cfg.matches[key] : undefined;
		if (chosen === "") return;
		// A match can also move someone who typed the wrong race: "race id|candidate".
		const [toRace, toName] = chosen?.includes("|") ? chosen.split("|") : [null, null];
		// If that person is no longer listed, go by what the response says.
		const target = races.find(
			(x) => x.id === toRace && x.candidates.some((c) => low(c.name) === low(toName ?? "")),
		);
		const race = target ?? findRace(races, asked);
		const wanted = target ? toName! : name;
		const exact = race?.candidates.filter((c) => low(c.name) === low(wanted)) ?? [];
		const fits = exact.length
			? exact
			: (race?.candidates.filter((c) => sameName(c.name, wanted)) ?? []);
		if (!race || fits.length !== 1) {
			if (!problems.some((p) => p.key === key))
				problems.push({
					key,
					name: name || "(no name)",
					race: asked || "(no race)",
					why: !race
						? "This race isn't on your list."
						: fits.length
							? "This fits more than one candidate."
							: "This name isn't on your list.",
					raceId: race?.id ?? null,
				});
			return;
		}
		// The latest submission wins, but the first one decides whether it was late.
		const time = timeCol < 0 ? line : parseTime(r[timeCol] ?? "", cfg.dateOrder),
			id = `${race.id}|${fits[0].name}`,
			prev = latest.get(id);
		if (prev) repeats.add(fits[0].name);
		const first = Math.min(time, prev?.first ?? time);
		latest.set(id, prev && prev.time > time ? { ...prev, first } : { time, first, row: r });
	});

	const data: Questionnaires = {
		generated,
		questions,
		races: races.map((race) => ({
			id: race.id,
			name: race.name,
			short: race.short,
			candidates: race.candidates
				.map((c) => {
					const s = latest.get(`${race.id}|${c.name}`);
					const base = { name: c.name, incumbent: !!c.incumbent, responded: !!s };
					if (!s) return base;
					const extra = cfg.lateExceptions?.find((e) => e.race === race.id && e.name === c.name);
					return {
						...base,
						submitted: timeCol < 0 ? "" : showTime(s.time),
						late: timeCol >= 0 && s.first >= (extra ? parseTime(extra.until) : deadline),
						answers: Object.fromEntries(questions.map((q) => [q.col, (s.row[q.col] ?? "").trim()])),
					};
				})
				.sort(
					(a, b) =>
						Number(b.incumbent) - Number(a.incumbent) || Number(b.responded) - Number(a.responded),
				),
		})),
	};
	const contact = data.races
		.flatMap((r) => r.candidates)
		.filter((c) =>
			Object.values(c.answers ?? {}).some(
				(a) =>
					hasStreet(a) || /[^\s@]+@[^\s@]+\.[a-z]{2,}|\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/i.test(a),
			),
		)
		.map((c) => c.name);
	return { data, leftOut, responses: latest.size, problems, repeats: [...repeats], contact };
}
