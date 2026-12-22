import { env } from "cloudflare:workers";

// Everything the group adds lives in this one database. "content" holds settings, answers
// and map boundaries as JSON. Decisions have their own table, plus a log of every save.
export interface Decision {
	race: string;
	choice: "none" | "endorse" | null;
	picks: string[];
	vote: string | null;
	notes: string | null;
	updated_by: string | null;
	updated_at: string | null;
}
type Row = Omit<Decision, "picks"> & { picks: string };

// Create the tables on first use, so no separate migration step is needed.
let ready: Promise<unknown> | null = null;
export function ensureSchema() {
	const columns = `choice TEXT CHECK (choice IN ('none', 'endorse')), picks TEXT NOT NULL,
		vote TEXT, notes TEXT, updated_by TEXT, updated_at TEXT`;
	ready ??= env.DB.batch([
		env.DB.prepare(
			"CREATE TABLE IF NOT EXISTS content (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
		),
		env.DB.prepare(`CREATE TABLE IF NOT EXISTS endorsements (race TEXT PRIMARY KEY, ${columns})`),
		env.DB.prepare(
			`CREATE TABLE IF NOT EXISTS endorsement_log (id INTEGER PRIMARY KEY AUTOINCREMENT, race TEXT NOT NULL, ${columns})`,
		),
	]).catch((e) => {
		ready = null;
		throw e;
	});
	return ready;
}

export async function getContent<T>(key: string): Promise<T | null> {
	const row = await env.DB.prepare("SELECT value FROM content WHERE key = ?")
		.bind(key)
		.first<{ value: string }>();
	return row ? (JSON.parse(row.value) as T) : null;
}
// A database row can hold 2 MB.
export class TooBig extends Error {}
const packed = (value: unknown) => {
	const text = JSON.stringify(value);
	if (new TextEncoder().encode(text).length > 1_900_000)
		throw new TooBig("That's too much data to save (the limit is 1.9 MB).");
	return text;
};
export async function setContent(key: string, value: unknown) {
	await env.DB.prepare(
		"INSERT INTO content (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2",
	)
		.bind(key, packed(value))
		.run();
}
/** Saves only if nothing is there yet. Returns whether it saved. */
export async function claimContent(key: string, value: unknown): Promise<boolean> {
	const r = await env.DB.prepare("INSERT OR IGNORE INTO content (key, value) VALUES (?1, ?2)")
		.bind(key, packed(value))
		.run();
	return r.meta.changes === 1;
}

// Interviews and photos have one row each, named "interview:<race>" and "photo:<race>:<candidate>".
export async function getAll<T>(prefix: string): Promise<Record<string, T>> {
	const { results } = await env.DB.prepare(
		"SELECT key, value FROM content WHERE substr(key, 1, ?2) = ?1",
	)
		.bind(prefix, prefix.length)
		.all<{ key: string; value: string }>();
	return Object.fromEntries(
		results.map((r) => [r.key.slice(prefix.length), JSON.parse(r.value) as T]),
	);
}
export const getKeys = async (prefix: string) =>
	(
		await env.DB.prepare("SELECT key FROM content WHERE substr(key, 1, ?2) = ?1")
			.bind(prefix, prefix.length)
			.all<{ key: string }>()
	).results.map((r) => r.key.slice(prefix.length));
/** Changes only the named fields, so two people editing different fields don't undo each other. */
export async function patchContent<T>(key: string, change: Partial<T>): Promise<T> {
	const row = await env.DB.prepare(
		"INSERT INTO content (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = json_patch(value, ?2) RETURNING value",
	)
		.bind(key, packed(change))
		.first<{ value: string }>();
	return JSON.parse(row!.value) as T;
}
export const deleteContent = (key: string) =>
	env.DB.prepare("DELETE FROM content WHERE key = ?").bind(key).run();
/** Decisions, interviews and photos made while trying out the sample. */
export const deletePractice = () =>
	env.DB.batch([
		env.DB.prepare("DELETE FROM endorsements"),
		env.DB.prepare("DELETE FROM endorsement_log"),
		env.DB.prepare("DELETE FROM content WHERE key LIKE 'interview:%' OR key LIKE 'photo:%'"),
	]);

/** Replaces everything except passwords, all at once: if any part fails, nothing changes. */
export async function replaceAll(
	content: Record<string, unknown>,
	decisions: Decision[],
	log: Decision[],
) {
	// Few, large statements: the free plan allows 50 for each request.
	const groups = <T>(items: T[]) => {
		const out: T[][] = [];
		let size = Infinity;
		for (const x of items) {
			const n = new TextEncoder().encode(JSON.stringify(x)).length;
			if (size + n > 1_500_000) {
				out.push([]);
				size = 0;
			}
			out.at(-1)!.push(x);
			size += n;
		}
		return out;
	};
	const fields = ["race", "choice", "picks", "vote", "notes", "updated_by", "updated_at"];
	const fill = (table: string, rows: Decision[]) =>
		groups(rows.map((d) => ({ ...d, picks: JSON.stringify(d.picks) }))).map((g) =>
			env.DB.prepare(
				`INSERT INTO ${table} (${fields.join(", ")}) SELECT ${fields.map((f) => `value ->> '${f}'`).join(", ")} FROM json_each(?1) ORDER BY key`,
			).bind(packed(g)),
		);
	const entries = Object.entries(content).filter(([, v]) => v !== null && v !== undefined);
	const big = entries.filter(([k]) => !/^(photo|interview):/.test(k));
	const small = entries.filter(([k]) => /^(photo|interview):/.test(k));
	await env.DB.batch([
		env.DB.prepare("DELETE FROM content WHERE key <> 'auth'"),
		env.DB.prepare("DELETE FROM endorsements"),
		env.DB.prepare("DELETE FROM endorsement_log"),
		...big.map(([k, v]) =>
			env.DB.prepare("INSERT INTO content (key, value) VALUES (?1, ?2)").bind(k, packed(v)),
		),
		...groups(small.map(([k, v]) => ({ k, v: JSON.stringify(v) }))).map((g) =>
			env.DB.prepare(
				"INSERT INTO content (key, value) SELECT value ->> 'k', value ->> 'v' FROM json_each(?1)",
			).bind(packed(g)),
		),
		...fill("endorsements", decisions),
		...fill("endorsement_log", log),
	]);
}

const unpack = (r: Row): Decision => ({ ...r, picks: JSON.parse(r.picks) as string[] });
export const getDecisions = async () =>
	(await env.DB.prepare("SELECT * FROM endorsements").all<Row>()).results.map(unpack);
export const getLog = async () =>
	(await env.DB.prepare("SELECT * FROM endorsement_log ORDER BY id").all<Row>()).results.map(
		unpack,
	);
export async function putDecision(d: Decision) {
	const v = [
		d.race,
		d.choice,
		JSON.stringify(d.picks),
		d.vote,
		d.notes,
		d.updated_by,
		d.updated_at,
	];
	await env.DB.batch([
		env.DB.prepare(
			`INSERT INTO endorsements (race, choice, picks, vote, notes, updated_by, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
			 ON CONFLICT(race) DO UPDATE SET choice = ?2, picks = ?3, vote = ?4, notes = ?5, updated_by = ?6, updated_at = ?7`,
		).bind(...v),
		env.DB.prepare(
			`INSERT INTO endorsement_log (race, choice, picks, vote, notes, updated_by, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
		).bind(...v),
	]);
}
export const deleteEverything = () =>
	env.DB.batch(
		["content", "endorsements", "endorsement_log"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
	);
