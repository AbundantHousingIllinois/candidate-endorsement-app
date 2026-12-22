import { env } from "cloudflare:workers";
import page from "./page.html?raw";
import loginPage from "./login.html?raw";
import setupPage from "./setup.html?raw";
import defaults from "../config.json";
import { ballotMarks } from "./ballot.ts";
import {
	dataWording,
	LANGUAGES,
	pageLanguages,
	raceName,
	readLanguages,
	type SiteWords,
	type Wording,
} from "./lang.ts";
import { extras, sampleData, type Questionnaires } from "./data.ts";
import {
	currentInterviews,
	type Interview,
	isPhoto,
	photoBytes,
	readDecisions,
	readInterviews,
	readPhotos,
	readQuestionnaires,
} from "./extras.ts";
import {
	type AuthSettings,
	clearCookie,
	loadAuth,
	newAuth,
	ROLES,
	type PasswordRole,
	roleFor,
	saveAuth,
	sessionCookie,
	setPassword,
	type Viewer,
	viewer,
} from "./auth.ts";
import {
	build,
	guessMapping,
	type Mapping,
	parseCsv,
	parseRoster,
	type Roster,
	rosterFromRows,
	rosterText,
} from "./importer.ts";
import {
	claimContent,
	type Decision,
	deleteContent,
	deleteEverything,
	deletePractice,
	ensureSchema,
	getAll,
	getContent,
	getDecisions,
	getKeys,
	getLog,
	patchContent,
	putDecision,
	replaceAll,
	setContent,
	TooBig,
} from "./store.ts";

type Settings = Omit<typeof defaults, "picksByRace" | "languages" | "siteWords"> & {
	/** Languages besides English, such as "es". */
	languages: string[];
	siteWords: Record<string, SiteWords>;
	/** Races with their own limit, by race id. */
	picksByRace: Record<string, number>;
};
interface Maps {
	credit: string;
	shapes: Record<string, { type: "Polygon" | "MultiPolygon"; coordinates: unknown[] }>;
}

const SECURITY_HEADERS = {
	"Cache-Control": "no-store",
	"X-Robots-Tag": "noindex, nofollow",
	"X-Frame-Options": "DENY",
	"X-Content-Type-Options": "nosniff",
	// Not "no-referrer": browsers would then send "Origin: null" with the sign-in form.
	"Referrer-Policy": "same-origin",
};
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json; charset=utf-8", ...SECURITY_HEADERS, ...extra },
	});
const bad = (error: string, status = 400) => json({ error }, status);
class Refused extends Error {}

// "<" is escaped so no setting can close the script tag early.
const html = (source: string, app: unknown, status = 200, extra: Record<string, string> = {}) =>
	new Response(
		source.replace('"__APP_CONFIG__"', () => JSON.stringify(app).replace(/</g, "\\u003c")),
		{
			status,
			headers: { "Content-Type": "text/html; charset=utf-8", ...SECURITY_HEADERS, ...extra },
		},
	);

const clean = (v: unknown, max = 2000): string | null =>
	typeof v === "string" ? v.trim().slice(0, max) || null : null;

const loadSettings = async (): Promise<Settings> => ({
	...defaults,
	...(await getContent<Partial<Settings>>("settings")),
});

async function loadRaces(settings: Settings) {
	const own = await getContent<Questionnaires>("questionnaires");
	const q = own ?? sampleData;
	const races = q.races.map((r) => ({
		...r,
		candidates: r.candidates.map((c) => ({
			...c,
			eligible: c.responded || !settings.requireQuestionnaire,
		})),
	}));
	return { isSample: !own, generated: q.generated, questions: q.questions, races };
}

// What members and the public get. Each field is named, so anything added to the app later
// stays out of their view until someone adds it here.
function answersOnly(d: Awaited<ReturnType<typeof loadRaces>>) {
	return {
		questions: d.questions,
		races: d.races.map((r) => ({
			id: r.id,
			name: r.name,
			short: r.short,
			candidates: r.candidates.map((c) => ({
				name: c.name,
				incumbent: c.incumbent,
				responded: c.responded,
				answers: c.answers,
			})),
		})),
	};
}

// asMember: a committee member looking at the public view.
async function getData(who: Viewer, asMember: boolean): Promise<Response> {
	const settings = await loadSettings();
	const [d, maps, own] = await Promise.all([
		loadRaces(settings),
		getContent<Maps>("maps"),
		getContent<Record<string, Wording>>("wording"),
	]);
	const wording = dataWording(settings.languages, own, d);
	const mapInfo =
		d.isSample || !maps ? null : { credit: maps.credit, races: Object.keys(maps.shapes) };
	if (asMember || who.role === "member" || who.role === "public") {
		const role = who.role === "public" ? "public" : "member";
		if (d.isSample) return bad("The candidates' answers aren't here yet. Check back soon.", 404);
		return json({
			role,
			...(who.role !== role ? { preview: true } : {}),
			maps: mapInfo,
			wording,
			...answersOnly(d),
		});
	}
	const { finance, results, ballotStatus } = extras(d.isSample);
	return json({
		role: who.role,
		viewer: who.name,
		canSignOut: !who.access,
		canEdit: who.role === "editor",
		...d,
		wording,
		maps: mapInfo,
		finance,
		results,
		// Only marks for candidates who can be endorsed go to the page, not the whole list.
		ballot: ballotStatus && {
			asOf: ballotStatus.asOf,
			source: ballotStatus.source,
			sourceUrl: ballotStatus.sourceUrl,
			races: ballotMarks(d.races, ballotStatus),
		},
		decisions: await getDecisions(),
		interviews: currentInterviews(await getAll<Interview>("interview:"), d.races),
		photos: await getKeys("photo:"),
	});
}

// Send only what changed: { candidates } or { participants }.
async function saveInterview(
	id: string,
	body: Record<string, unknown>,
	who: Viewer,
): Promise<Response> {
	const settings = await loadSettings();
	const race = (await loadRaces(settings)).races.find((r) => r.id === id);
	if (!race) return bad(`Unknown ${settings.race.one}`, 404);
	const change: Partial<Interview> = {};
	if (Array.isArray(body.candidates)) {
		const names = [...new Set(body.candidates)];
		if (!names.every((n) => race.candidates.some((c) => c.name === n)))
			return bad(`That candidate isn't in this ${settings.race.one}`);
		change.candidates = names as string[];
	}
	if (typeof body.participants === "string") change.participants = clean(body.participants) ?? "";
	if (!Object.keys(change).length) return bad("Nothing to save");
	change.updated_by = who.name || "An editor";
	change.updated_at = new Date().toISOString();
	const saved = await patchContent<Interview>(`interview:${id}`, change);
	return json(currentInterviews({ [id]: saved }, [race])[0]);
}

async function savePhoto(b: Record<string, unknown>): Promise<Response> {
	const d = await loadRaces(await loadSettings());
	if (d.isSample) return bad("Import your own candidates first.");
	const race = d.races.find((r) => r.id === b.race);
	if (!race?.candidates.some((c) => c.name === b.name)) return bad("Unknown candidate", 404);
	const key = `photo:${race.id}:${b.name as string}`;
	if (b.image === null) await deleteContent(key);
	else if (isPhoto(b.image)) await setContent(key, b.image);
	else return bad("That photo couldn't be read. Try a JPEG or PNG.");
	return json({ photos: await getKeys("photo:") });
}

async function saveDecision(
	id: string,
	body: Record<string, unknown>,
	who: Viewer,
): Promise<Response> {
	const settings = await loadSettings();
	const race = (await loadRaces(settings)).races.find((r) => r.id === id);
	if (!race) return bad(`Unknown ${settings.race.one}`, 404);
	const choice = (body.choice ?? null) as Decision["choice"];
	if (choice !== null && choice !== "none" && choice !== "endorse") return bad("Bad choice");
	const picks =
		choice === "endorse" && Array.isArray(body.picks)
			? body.picks.map((p) => clean(p, 200) ?? "")
			: [];
	if (choice === "endorse" && !picks.length) return bad("Choose at least one candidate");
	const limit = limitFor(settings, id);
	if (picks.length > limit) return bad(`Choose no more than ${limit}`);
	if (new Set(picks).size !== picks.length) return bad("Each candidate can be chosen once");
	for (const p of picks)
		if (!race.candidates.some((c) => c.eligible && c.name === p))
			return bad(`${p || "That candidate"} can't be endorsed in this ${settings.race.one}`);
	const d: Decision = {
		race: id,
		choice,
		picks,
		vote: clean(body.vote, 200),
		notes: clean(body.notes, 5000),
		updated_by: who.name || "An editor",
		updated_at: new Date().toISOString(),
	};
	await putDecision(d);
	return json(d);
}

// Opens in Excel or Google Sheets. Text that could run as a formula gets a leading apostrophe.
const csvCell = (v: unknown) => {
	const s = v === null || v === undefined ? "" : String(v as string | number);
	return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
};
const csv = (rows: unknown[][]) =>
	"\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const download = (body: string, name: string, type: string) =>
	new Response(body, {
		headers: {
			"Content-Type": `${type}; charset=utf-8`,
			"Content-Disposition": `attachment; filename="${name}"`,
			...SECURITY_HEADERS,
		},
	});

async function decisionsFile(): Promise<Response> {
	const settings = await loadSettings();
	const [{ races }, decisions] = await Promise.all([loadRaces(settings), getDecisions()]);
	const rows = races.map((r) => {
		const d = decisions.find((x) => x.race === r.id);
		return [
			r.name,
			d?.choice === "endorse" ? "Endorse" : d?.choice === "none" ? "No endorsement" : "Not decided",
			d?.picks.join("; "),
			d?.vote,
			d?.notes,
			d?.updated_by,
			d?.updated_at,
		];
	});
	const one = settings.race.one;
	return download(
		csv([
			[
				one[0].toUpperCase() + one.slice(1),
				"Decision",
				"Candidates",
				"Vote",
				"Notes",
				"Last saved by",
				"Last saved (UTC)",
			],
			...rows,
		]),
		`endorsement-decisions-${new Date().toISOString().slice(0, 10)}.csv`,
		"text/csv",
	);
}

// --- Setup, for editors ---

const atMost20 = (v: unknown) => (Number(v) >= 1 ? Math.min(20, Math.round(Number(v))) : undefined);
/** How many candidates the committee can endorse in this race. */
const limitFor = (s: Settings, race: string) => s.picksByRace?.[race] ?? s.maxPicks;

function readSettings(b: Record<string, unknown>, now: Settings): Settings {
	const race = (b.race ?? {}) as Record<string, unknown>,
		colors = (b.colors ?? {}) as Record<string, unknown>;
	const color = (v: unknown, was: string) =>
		typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : was;
	return {
		title: clean(b.title, 100) ?? now.title,
		subtitle: clean(b.subtitle, 100) ?? now.subtitle,
		intro: typeof b.intro === "string" ? (clean(b.intro, 1000) ?? "") : now.intro,
		race: { one: clean(race.one, 30) ?? now.race.one, many: clean(race.many, 30) ?? now.race.many },
		incumbentPrefix:
			typeof b.incumbentPrefix === "string"
				? b.incumbentPrefix.trim().slice(0, 20) + (b.incumbentPrefix.trim() ? " " : "")
				: now.incumbentPrefix,
		incumbentTag: clean(b.incumbentTag, 30) ?? now.incumbentTag,
		electionYear: clean(b.electionYear, 10) ?? now.electionYear,
		requireQuestionnaire:
			typeof b.requireQuestionnaire === "boolean"
				? b.requireQuestionnaire
				: now.requireQuestionnaire,
		maxPicks: atMost20(b.maxPicks) ?? now.maxPicks,
		picksByRace:
			b.picksByRace && typeof b.picksByRace === "object"
				? Object.fromEntries(
						Object.entries(b.picksByRace)
							.filter(([id, n]) => /^[a-z0-9-]{1,60}$/.test(id) && atMost20(n))
							.map(([id, n]) => [id, atMost20(n)!]),
					)
				: (now.picksByRace ?? {}),
		...(b.languages || b.siteWords
			? (({ languages, siteWords }) => ({ languages, siteWords }))(readLanguages(b))
			: { languages: now.languages, siteWords: now.siteWords }),
		colors: {
			primary: color(colors.primary, now.colors.primary),
			accent: color(colors.accent, now.colors.accent),
		},
	};
}

function readMapping(v: unknown, head: string[]): Mapping {
	const g = guessMapping(head);
	if (!v || typeof v !== "object") return g;
	const m = v as Partial<Mapping>;
	const column = (c: unknown, fallback: string) =>
		typeof c === "string" && head.includes(c) ? c : fallback;
	return {
		timestampColumn: m.timestampColumn === null ? null : column(m.timestampColumn, "") || null,
		nameColumn: column(m.nameColumn, g.nameColumn),
		raceColumn: column(m.raceColumn, g.raceColumn),
		officeColumn: m.officeColumn === undefined ? null : column(m.officeColumn, "") || null,
		excludeColumns: Array.isArray(m.excludeColumns)
			? m.excludeColumns.filter((c) => typeof c === "string")
			: g.excludeColumns,
		dateOrder: m.dateOrder === "DMY" ? "DMY" : "MDY",
		deadline: clean(m.deadline, 30),
		matches: Object.fromEntries(
			Object.entries(m.matches ?? {}).filter(([, x]) => typeof x === "string"),
		),
	};
}

// Reads the CSV and reports what it found. With save: true and nothing left to fix, saves it.
// The CSV itself isn't kept, so contact columns are never stored.
async function importAnswers(b: Record<string, unknown>): Promise<Response> {
	if (typeof b.csv !== "string" || !b.csv.trim()) return bad("Choose a CSV file first.");
	const first = b.csv.slice(0, b.csv.indexOf("\n") + 1 || undefined);
	const comma =
		!first.includes(",") && first.includes(";")
			? ";"
			: !first.includes(",") && first.includes("\t")
				? "\t"
				: ",";
	const rows = parseCsv(b.csv, comma);
	if (rows.length < 2)
		return bad(
			"This file has no responses. It needs a row of questions, then one row for each response.",
		);
	const head = rows[0].map((h) => h.trim());
	const twice = head.find((h, i) => h && head.indexOf(h) !== i);
	if (twice)
		return bad(
			`Two columns are named "${twice}". Rename one in the spreadsheet, then export it again.`,
		);
	const mapping = readMapping(b.mapping, head);
	const before = (await getContent<Roster[]>("roster")) ?? [];
	// Until the first import, any decisions are practice ones for the made-up sample.
	const firstTime = !(await getContent("questionnaires"));
	const found = { columns: head.filter(Boolean), rows: rows.length - 1, mapping };
	if (!mapping.nameColumn || !mapping.raceColumn)
		return json({ ...found, roster: rosterText(before), needsColumns: true });

	const suggested = before.length
		? rosterText(before)
		: rosterFromRows(rows, mapping, (await loadSettings()).race.one);
	const text = typeof b.roster === "string" ? b.roster : suggested;
	const roster = parseRoster(text, before);
	// The browser knows what day it is there. This server is on UTC.
	const generated =
		clean(b.today, 30) ?? new Date().toLocaleDateString("en-US", { dateStyle: "medium" });
	const r = build(rows, roster, mapping, generated);
	const summary = {
		responses: r.responses,
		leftOut: r.leftOut,
		problems: r.problems,
		repeats: r.repeats,
		contact: r.contact,
		questions: r.data.questions.map((q) =>
			q.kind === "choice" ? `${q.text} [${q.label}]` : q.text,
		),
		races: roster.map((x) => ({
			id: x.id,
			name: x.name,
			candidates: r.data.races
				.find((y) => y.id === x.id)!
				.candidates.map((c) => ({ name: c.name, responded: c.responded })),
		})),
	};
	// A decision for a race or candidate that's no longer listed would silently disappear.
	const lost = (firstTime ? [] : await getDecisions())
		.filter((d) => d.choice)
		.filter((d) => {
			const race = roster.find((x) => x.id === d.race);
			return !race || d.picks.some((p) => !race.candidates.some((c) => c.name === p));
		})
		.map(
			(d) =>
				`${before.find((x) => x.id === d.race)?.name ?? d.race}${d.picks.length ? ` (${d.picks.join(", ")})` : ""}`,
		);
	const ready = !r.problems.length && !lost.length;
	if (b.save === true && ready) {
		if (firstTime) await deletePractice();
		await setContent("questionnaires", r.data);
		await setContent("roster", roster);
		await setContent("mapping", mapping);
	}
	return json({ ...found, roster: text, ...summary, lost, saved: b.save === true && ready });
}

function readMaps(b: Record<string, unknown>, roster: Roster[]): Maps {
	const shapes: Maps["shapes"] = {};
	const inRange = (c: unknown): boolean =>
		Array.isArray(c) &&
		c.length > 0 &&
		(typeof c[0] === "number"
			? c.length >= 2 && Math.abs(c[0]) <= 180 && typeof c[1] === "number" && Math.abs(c[1]) <= 90
			: c.every(inRange));
	for (const [id, g] of Object.entries(
		(b.shapes ?? {}) as Record<string, Maps["shapes"][string]>,
	)) {
		if (!roster.some((r) => r.id === id)) continue;
		if (!["Polygon", "MultiPolygon"].includes(g?.type) || !inRange(g.coordinates))
			throw new Refused(
				"This file's coordinates aren't longitude and latitude. Download it as GeoJSON in WGS 84.",
			);
		shapes[id] = { type: g.type, coordinates: g.coordinates };
	}
	return { credit: clean(b.credit, 200) ?? "", shapes };
}

// Puts back a downloaded backup. Passwords and who can see the site stay as they are now.
async function restore(b: Record<string, unknown>): Promise<Response> {
	const f = (b.backup ?? {}) as Record<string, unknown>;
	const questionnaires = readQuestionnaires(f.questionnaires);
	if (!questionnaires)
		return bad("This isn't a full backup from this app, or it was made before any answers.");
	const roster: Roster[] = questionnaires.races.map((r) => ({
		id: r.id,
		name: r.name,
		short: r.short,
		candidates: r.candidates.map((c) => ({ name: c.name, incumbent: c.incumbent })),
	}));
	const m = (f.mapping ?? null) as Partial<Mapping> | null;
	const columns = m && [
		m.nameColumn,
		m.raceColumn,
		m.officeColumn,
		m.timestampColumn,
		...(Array.isArray(m.excludeColumns) ? m.excludeColumns : []),
	];
	const keyed = (prefix: string, all: Record<string, unknown>) =>
		Object.entries(all).map(([k, v]) => [prefix + k, v]);
	const decisions = readDecisions(f.decisions);
	await replaceAll(
		{
			settings: readSettings((f.settings ?? {}) as Record<string, unknown>, defaults),
			questionnaires,
			roster,
			mapping: columns && readMapping(m, columns.filter((c) => typeof c === "string") as string[]),
			wording: f.wording ? readLanguages({ wording: f.wording }).wording : null,
			maps: f.maps ? readMaps(f.maps as Record<string, unknown>, roster) : null,
			...Object.fromEntries(keyed("interview:", readInterviews(f.interviews))),
			...Object.fromEntries(keyed("photo:", readPhotos(f.photos))),
		},
		decisions,
		readDecisions(f.log),
	);
	return json({ races: roster.length, decisions: decisions.filter((d) => d.choice).length });
}

async function setup(
	action: string,
	request: Request,
	who: Viewer,
	auth: AuthSettings,
): Promise<Response> {
	if (request.method === "GET" && action === "") {
		const [settings, roster, mapping, maps, q] = await Promise.all([
			loadSettings(),
			getContent<Roster[]>("roster"),
			getContent<Mapping>("mapping"),
			getContent<Maps>("maps"),
			getContent<Questionnaires>("questionnaires"),
		]);
		return json({
			settings,
			mapping,
			races: roster ?? [],
			roster: rosterText(roster ?? []),
			responses: q?.races.flatMap((r) => r.candidates).filter((c) => c.responded).length ?? 0,
			generated: q?.generated ?? null,
			maps: maps ? { credit: maps.credit, races: Object.keys(maps.shapes) } : null,
			passwords: Object.fromEntries(ROLES.map((r) => [r, !!auth.hashes[r]])),
			public: auth.public,
			access: !!who.access,
			// Every language there is, with the race names it can work out by itself.
			languages: Object.entries(LANGUAGES).map(([id, l]) => ({
				id,
				name: l.name,
				english: l.english,
				text: l.text,
				words: l.races,
				races: Object.fromEntries((roster ?? []).map((r) => [r.id, raceName(id, r.name)])),
			})),
			wording: (await getContent("wording")) ?? {},
			questions: [...new Set((q?.questions ?? []).flatMap((x) => [x.text, x.label]))],
		});
	}
	if (request.method === "GET" && action === "backup") {
		const [
			settings,
			roster,
			mapping,
			maps,
			questionnaires,
			decisions,
			log,
			interviews,
			photos,
			wording,
		] = await Promise.all([
			loadSettings(),
			getContent("roster"),
			getContent("mapping"),
			getContent("maps"),
			getContent("questionnaires"),
			getDecisions(),
			getLog(),
			getAll("interview:"),
			getAll("photo:"),
			getContent("wording"),
		]);
		const made = new Date().toISOString();
		return json(
			{
				made,
				settings,
				roster,
				mapping,
				maps,
				questionnaires,
				decisions,
				log,
				interviews,
				photos,
				wording,
			},
			200,
			{
				"Content-Disposition": `attachment; filename="endorsement-backup-${made.slice(0, 10)}.json"`,
			},
		);
	}
	if (request.method === "GET" && action === "decisions") return decisionsFile();
	if (request.method !== "POST") return bad("Not found", 404);
	const b = await readBody(request);
	switch (action) {
		case "settings": {
			const s = readSettings(b, await loadSettings());
			await setContent("settings", s);
			// Decisions made under the old rules stay, so say which ones no longer fit.
			const { races } = await loadRaces(s);
			const broken = (await getDecisions()).flatMap((d) => {
				const r = races.find((x) => x.id === d.race);
				const fits =
					d.picks.length <= limitFor(s, d.race) &&
					d.picks.every((p) => r?.candidates.some((c) => c.name === p && c.eligible));
				return r && !fits ? [r.name] : [];
			});
			return json({ settings: s, broken });
		}
		case "languages": {
			const { languages, siteWords, wording } = readLanguages(b);
			await setContent("wording", wording);
			await setContent("settings", { ...(await loadSettings()), languages, siteWords });
			return json({ languages, siteWords, wording });
		}
		case "import":
			return importAnswers(b);
		case "maps": {
			const maps = readMaps(b, (await getContent<Roster[]>("roster")) ?? []);
			await setContent("maps", maps);
			return json({ races: Object.keys(maps.shapes) });
		}
		case "password": {
			const role = b.role as PasswordRole;
			if (!ROLES.includes(role)) return bad("Unknown group");
			if (b.off === true) {
				if (role === "editor") return bad("Editors always need a password.");
				delete auth.hashes[role];
				await saveAuth(auth);
				return json({ off: true });
			}
			const password = await setPassword(auth, role);
			await saveAuth(auth);
			// A new editor password signs out every editor, so keep this one signed in.
			const cookie =
				role === "editor" && !who.access
					? { "Set-Cookie": await sessionCookie(new URL(request.url), auth, role, who.name) }
					: undefined;
			return json({ password }, 200, cookie);
		}
		case "public": {
			if (b.on === true && !(await getContent("questionnaires")))
				return bad("Import the answers first.");
			auth.public = b.on === true;
			await saveAuth(auth);
			return json({ public: auth.public });
		}
		case "restore":
			return restore(b);
		case "delete":
			if (b.confirm !== "delete everything") return bad('Type "delete everything" to confirm.');
			await deleteEverything();
			return json({ deleted: true }, 200, { "Set-Cookie": clearCookie(new URL(request.url)) });
	}
	return bad("Not found", 404);
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
	if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json")
		throw new Refused("Expected JSON");
	const b: unknown = await request.json().catch(() => null);
	if (!b || typeof b !== "object" || Array.isArray(b)) throw new Refused("Bad JSON");
	return b as Record<string, unknown>;
}

async function signIn(
	request: Request,
	url: URL,
	auth: AuthSettings,
	app: Settings,
): Promise<Response> {
	const again = (message: string, status: number) => html(loginPage, { ...app, message }, status);
	const limiter = (
		env as { LOGIN_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> } }
	).LOGIN_LIMIT;
	const key = request.headers.get("CF-Connecting-IP") ?? "local";
	if (limiter && !(await limiter.limit({ key })).success)
		return again("Too many tries. Wait a minute, then try again.", 429);
	const form = await request.formData().catch(() => null);
	const typed = form?.get("password");
	const role = await roleFor(auth, typeof typed === "string" ? typed : "");
	if (!role) return again("That password isn't right.", 401);
	const cookie = await sessionCookie(url, auth, role, clean(form?.get("name"), 60) ?? "");
	return new Response(null, {
		status: 303,
		headers: { ...SECURITY_HEADERS, Location: "/", "Set-Cookie": cookie },
	});
}

async function handle(request: Request, ctx: ExecutionContext): Promise<Response> {
	const url = new URL(request.url),
		path = url.pathname;
	// Other websites can't send changes here with someone's sign-in.
	if (!["GET", "HEAD"].includes(request.method) && request.headers.get("Origin") !== url.origin)
		return bad("Please try again from the site itself.", 403);
	await ensureSchema();
	let auth = await loadAuth();
	const who = await viewer(request, ctx, auth);

	// A brand-new site: the first person to open it sets it up and becomes its editor.
	if (!auth) {
		if (path === "/api/claim" && request.method === "POST" && !who) {
			const b = await readBody(request);
			const fresh = newAuth();
			const password = await setPassword(fresh, "editor");
			if (!(await claimContent("auth", fresh)))
				return bad("Someone already set up this site.", 409);
			return json({ password }, 200, {
				"Set-Cookie": await sessionCookie(url, fresh, "editor", clean(b.name, 60) ?? ""),
			});
		}
		if (!who)
			return path.startsWith("/api/")
				? bad("Not set up yet", 403)
				: html(setupPage, { ...defaults, claim: true });
		await claimContent("auth", newAuth());
		auth = (await loadAuth())!;
	}

	const settings = await loadSettings();
	const app = { ...settings, lang: pageLanguages(settings.languages, settings.siteWords) };
	if (path === "/login" && !who?.access) {
		if (request.method === "POST") return signIn(request, url, auth, app);
		return html(loginPage, app);
	}
	if (path === "/logout" && request.method === "POST")
		return new Response(null, {
			status: 303,
			headers: { Location: "/login", "Set-Cookie": clearCookie(url) },
		});
	if (!who) return path.startsWith("/api/") ? bad("Sign in first", 401) : html(loginPage, app, 401);

	const get = request.method === "GET" || request.method === "HEAD";
	if (path === "/" && get)
		return html(page, app, 200, who.role === "public" ? { "X-Robots-Tag": "all" } : {});
	if (path === "/api/data" && get) return getData(who, url.searchParams.get("view") === "public");
	const map = path.match(/^\/api\/map\/([a-z0-9-]{1,60})$/);
	if (map && get) {
		const maps = await getContent<Maps>("maps");
		return maps && Object.hasOwn(maps.shapes, map[1])
			? json(maps.shapes[map[1]])
			: bad("No map", 404);
	}

	const decision = path.match(/^\/api\/decisions\/([a-z0-9-]{1,60})$/);
	const photo = path.match(/^\/api\/photo\/([a-z0-9-]{1,60})$/);
	if (photo && get) {
		if (who.role !== "editor" && who.role !== "committee") return bad("Not found", 404);
		const image = await getContent<string>(
			`photo:${photo[1]}:${url.searchParams.get("name") ?? ""}`,
		);
		if (!image) return bad("No photo", 404);
		return new Response(photoBytes(image), {
			headers: { ...SECURITY_HEADERS, "Content-Type": "image/jpeg" },
		});
	}
	const interview = path.match(/^\/api\/interviews\/([a-z0-9-]{1,60})$/);
	const toSetup = path === "/setup" || path.startsWith("/api/setup");
	if (!decision && !interview && path !== "/api/photo" && !toSetup) return bad("Not found", 404);
	if (who.role !== "editor")
		return path === "/setup" ? html(loginPage, app, 403) : bad("Only editors can do this", 403);
	if (decision)
		return request.method === "PUT"
			? saveDecision(decision[1], await readBody(request), who)
			: bad("Not found", 404);
	if (interview)
		return request.method === "PUT"
			? saveInterview(interview[1], await readBody(request), who)
			: bad("Not found", 404);
	if (path === "/api/photo")
		return request.method === "PUT" ? savePhoto(await readBody(request)) : bad("Not found", 404);
	if (path === "/setup" && get) return html(setupPage, app);
	const action = path.match(/^\/api\/setup(?:\/([a-z]+))?$/);
	return action ? setup(action[1] ?? "", request, who, auth) : bad("Not found", 404);
}

export default {
	async fetch(request: Request, _env: unknown, ctx: ExecutionContext): Promise<Response> {
		try {
			return await handle(request, ctx);
		} catch (e) {
			if (e instanceof TooBig) return bad(e.message, 413);
			// Problems with a file or a form are the reader's to fix, so say what's wrong.
			if (
				e instanceof Refused ||
				(e instanceof Error &&
					e.constructor === Error &&
					new URL(request.url).pathname.startsWith("/api/setup/"))
			)
				return bad(e.message);
			console.error(e);
			return bad("Something went wrong. Try again.", 500);
		}
	},
} satisfies ExportedHandler;
