import { env } from "cloudflare:workers";
import page from "./page.html?raw";
import config from "../config.json";
import { ballotMarks } from "./ballot.ts";
import { ballotStatus, finance, isSample, questionnaires, results } from "./data.ts";

type Slate = "none" | "one" | "two";
interface Decision {
	race: string;
	slate: Slate | null;
	pick1: string | null;
	pick2: string | null;
	vote: string | null;
	notes: string | null;
	updated_by: string | null;
	updated_at: string | null;
}

// Only the "app" part of config.json goes to the browser. "import" can name candidates.
const app = config.app;

const SECURITY_HEADERS = {
	"Cache-Control": "no-store",
	"X-Robots-Tag": "noindex, nofollow",
	"X-Frame-Options": "DENY",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
};

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json; charset=utf-8", ...SECURITY_HEADERS },
	});

// "<" is escaped so no setting can close the script tag early.
const html = page.replace('"__APP_CONFIG__"', () => JSON.stringify(app).replace(/</g, "\\u003c"));

// Who is signed in. Cloudflare Access must have authenticated the request;
// anything else is refused, so the app stays closed even if Access is turned off.
// For local development, cloudflare.config.ts simulates an Access identity.
async function viewer(ctx: ExecutionContext): Promise<string | null> {
	const access = (
		ctx as ExecutionContext & {
			access?: { getIdentity(): Promise<{ email?: string } | undefined> };
		}
	).access;
	if (access) {
		const id = await access.getIdentity();
		return id?.email ?? "signed-in user";
	}
	return null;
}

// Create the tables on first use, so no separate migration step is needed.
let schemaReady: Promise<unknown> | null = null;
function ensureSchema() {
	schemaReady ??= env.DB.batch([
		env.DB.prepare(`CREATE TABLE IF NOT EXISTS decisions (
			race TEXT PRIMARY KEY, slate TEXT CHECK (slate IN ('none', 'one', 'two')),
			pick1 TEXT, pick2 TEXT, vote TEXT, notes TEXT, updated_by TEXT, updated_at TEXT)`),
		env.DB.prepare(`CREATE TABLE IF NOT EXISTS decision_log (
			id INTEGER PRIMARY KEY AUTOINCREMENT, race TEXT NOT NULL, slate TEXT,
			pick1 TEXT, pick2 TEXT, vote TEXT, notes TEXT, updated_by TEXT, updated_at TEXT)`),
	]).catch((e) => {
		schemaReady = null;
		throw e;
	});
	return schemaReady;
}

// Only people on the EDITORS list (a Worker secret: comma-separated emails) can
// edit and save the Committee vote box. Anyone else Access lets in sees it
// read-only. If EDITORS isn't set, nobody can edit.
function canEdit(email: string): boolean {
	const editors = String((env as { EDITORS?: string }).EDITORS ?? "")
		.split(",")
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);
	return editors.includes(email.trim().toLowerCase());
}

// Who can be endorsed: everyone, or only questionnaire respondents (config.json).
const races = questionnaires.races.map((r) => ({
	...r,
	candidates: r.candidates.map((c) => ({
		...c,
		eligible: c.responded || !app.requireQuestionnaire,
	})),
}));
const eligible = new Map(
	races.map((r) => [r.id, new Set(r.candidates.filter((c) => c.eligible).map((c) => c.name))]),
);

// Only marks for candidates who can be endorsed go to the page, not the whole list.
const ballot = ballotStatus && {
	asOf: ballotStatus.asOf,
	source: ballotStatus.source,
	sourceUrl: ballotStatus.sourceUrl,
	races: ballotMarks(races, ballotStatus),
};

function clean(v: unknown, max = 2000): string | null {
	if (typeof v !== "string") return null;
	const t = v.trim().slice(0, max);
	return t || null;
}

async function saveDecision(
	race: string,
	body: Record<string, unknown>,
	who: string,
): Promise<Response> {
	const names = eligible.get(race);
	if (!names) return json({ error: `Unknown ${app.race.one}` }, 404);

	const slate = (body.slate ?? null) as Slate | null;
	if (slate !== null && !["none", "one", "two"].includes(slate))
		return json({ error: "Bad slate choice" }, 400);

	let pick1 = clean(body.pick1, 200);
	let pick2 = clean(body.pick2, 200);
	if (slate === "none" || slate === null) pick1 = pick2 = null;
	if (slate === "one") pick2 = null;
	for (const p of [pick1, pick2])
		if (p && !names.has(p))
			return json({ error: `${p} can't be endorsed in this ${app.race.one}` }, 400);
	if (pick1 && pick1 === pick2) return json({ error: "Pick two different candidates" }, 400);
	if ((slate === "one" && !pick1) || (slate === "two" && !(pick1 && pick2)))
		return json({ error: "Choose the candidates on the slate" }, 400);

	const row = {
		slate,
		pick1,
		pick2,
		vote: clean(body.vote, 200),
		notes: clean(body.notes),
		updated_by: who,
		updated_at: new Date().toISOString(),
	};
	const values = [
		race,
		row.slate,
		row.pick1,
		row.pick2,
		row.vote,
		row.notes,
		row.updated_by,
		row.updated_at,
	];
	await env.DB.batch([
		env.DB.prepare(
			`INSERT INTO decisions (race, slate, pick1, pick2, vote, notes, updated_by, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
			 ON CONFLICT(race) DO UPDATE SET slate = ?2, pick1 = ?3, pick2 = ?4, vote = ?5, notes = ?6, updated_by = ?7, updated_at = ?8`,
		).bind(...values),
		env.DB.prepare(
			`INSERT INTO decision_log (race, slate, pick1, pick2, vote, notes, updated_by, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
		).bind(...values),
	]);
	return json({ race, ...row });
}

export default {
	async fetch(request: Request, _env: unknown, ctx: ExecutionContext): Promise<Response> {
		const who = await viewer(ctx);
		if (!who) {
			return new Response(`Sign-in required. ${app.signInHelp}`, {
				status: 403,
				headers: { "Content-Type": "text/plain; charset=utf-8", ...SECURITY_HEADERS },
			});
		}

		const url = new URL(request.url);
		if (url.pathname.startsWith("/api/")) await ensureSchema();

		if (url.pathname === "/" && request.method === "GET") {
			return new Response(html, {
				headers: { "Content-Type": "text/html; charset=utf-8", ...SECURITY_HEADERS },
			});
		}

		if (url.pathname === "/api/data" && request.method === "GET") {
			const { results: decisions } =
				await env.DB.prepare("SELECT * FROM decisions").all<Decision>();
			return json({
				viewer: who,
				canEdit: canEdit(who),
				isSample,
				...questionnaires,
				races,
				finance,
				results,
				ballot,
				decisions,
			});
		}

		const m = url.pathname.match(/^\/api\/decisions\/([a-z0-9-]{1,60})$/);
		if (m && request.method === "PUT") {
			if (!canEdit(who))
				return json({ error: "You can view the Committee vote box but not edit it" }, 403);
			if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
				return json({ error: "Expected JSON" }, 415);
			}
			let body: unknown;
			try {
				body = await request.json();
			} catch {
				return json({ error: "Bad JSON" }, 400);
			}
			if (!body || typeof body !== "object") return json({ error: "Bad JSON" }, 400);
			return saveDecision(m[1], body as Record<string, unknown>, who);
		}

		return json({ error: "Not found" }, 404);
	},
} satisfies ExportedHandler;
