import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import csv from "../sample/responses.csv?raw";
import worker from "../src/index.ts";
import { deleteEverything, ensureSchema } from "../src/store.ts";

const U = "https://example.com";
type Any = any; // responses are checked by the tests themselves
const call = (
	path: string,
	cookie = "",
	body?: unknown,
	method = "POST",
	ctx: unknown = {},
	origin = U,
) =>
	worker.fetch(
		new Request(U + path, {
			headers: {
				Cookie: cookie,
				...(body === undefined ? {} : { Origin: origin, "Content-Type": "application/json" }),
			},
			...(body === undefined ? {} : { method, body: JSON.stringify(body) }),
		}),
		env,
		ctx as ExecutionContext,
	);
const read = async (r: Response | Promise<Response>): Promise<Any> => (await r).json();
const cookieOf = (r: Response) => r.headers.get("Set-Cookie")?.split(";")[0] ?? "";
const login = (password: string, name = "") =>
	worker.fetch(
		new Request(U + "/login", {
			method: "POST",
			// A new address each time, so the tests don't hit the limit on tries.
			headers: { Origin: U, "CF-Connecting-IP": crypto.randomUUID() },
			body: new URLSearchParams({ password, name }),
		}),
		env,
		{} as ExecutionContext,
	);
async function claim() {
	const r = await call("/api/claim", "", { name: "Ed Itor" });
	return { cookie: cookieOf(r), password: ((await r.json()) as Any).password as string };
}
const password = async (editor: string, role: string) =>
	(await read(call("/api/setup/password", editor, { role }))).password as string;
const roster = `1st District, Clover Meadowlark, incumbent
1st District, Hazel Thicketson
2nd District, Ash Birchgrove, incumbent
2nd District, Juniper Hollowell
2nd District, Moss Fernwood`;
const small = `Submitted at,Your name,District,Email,1) Why run?,2) Support? [Homes]
12/10/2026 9:00:00,Clover Meadowlark,1,c@example.com,"Old answer",Yes
12/11/2026 9:00:00,Clover Meadowlark,1,c@example.com,"New answer",Yes
12/12/2026 9:00:00,Juniper Hollowell,District 2,j@example.com,Because,No`;
const importSmall = (editor: string, more = {}) =>
	call("/api/setup/import", editor, { csv: small, roster, save: true, ...more });

beforeEach(async () => {
	await ensureSchema();
	await deleteEverything();
});

describe("first visit", () => {
	it("lets one person set up the site, then nobody else", async () => {
		expect(await (await call("/")).text()).toContain('"claim":true');
		expect((await call("/api/data")).status).toBe(403);
		const { cookie } = await claim();
		expect((await call("/setup", cookie)).status).toBe(200);
		expect((await call("/api/claim", "", {})).status).toBe(401);
		expect(await (await call("/")).text()).not.toContain('"claim":true');
	});
	it("gives the site to only one of two people who try at once", async () => {
		const all = await Promise.all([call("/api/claim", "", {}), call("/api/claim", "", {})]);
		expect(all.filter((r) => r.status === 200)).toHaveLength(1);
	});
});

describe("sign-in", () => {
	it("needs the right password, however it's typed", async () => {
		const { password: pw } = await claim();
		expect((await login("not-the-right-one")).status).toBe(401);
		expect((await login("")).status).toBe(401);
		const ok = await login(` ${pw.replaceAll("-", " ").toUpperCase()} `, "Ann");
		expect(ok.status).toBe(303);
		expect(ok.headers.get("Set-Cookie")).toMatch(
			/^__Host-session=.*HttpOnly; SameSite=Lax; Secure$/,
		);
		expect(await read(call("/api/data", cookieOf(ok)))).toMatchObject({
			role: "editor",
			viewer: "Ann",
		});
	});
	it("a new password signs out the people who had the old one", async () => {
		const { cookie } = await claim();
		const member = cookieOf(await login(await password(cookie, "member")));
		expect((await call("/setup", member)).status).toBe(403);
		await password(cookie, "member");
		expect((await call("/api/data", member)).status).toBe(401);
		const again = cookieOf(await login(await password(cookie, "member")));
		await call("/api/setup/password", cookie, { role: "member", off: true });
		expect((await call("/api/data", again)).status).toBe(401);
	});
	it("refuses a cookie with a different role in it", async () => {
		const { cookie } = await claim();
		const member = cookieOf(await login(await password(cookie, "member")));
		expect((await call("/api/data", member.replace("=member", "=editor"))).status).toBe(401);
	});
	it("refuses changes sent from other websites", async () => {
		const { cookie } = await claim();
		expect(
			(await call("/api/setup/public", cookie, { on: true }, "POST", {}, "https://evil.example"))
				.status,
		).toBe(403);
	});
	it("follows Cloudflare Access when it's on, and ignores passwords", async () => {
		await claim();
		(env as { EDITORS?: string }).EDITORS = "Lead@example.com";
		const as = (email: string) => ({ access: { getIdentity: async () => ({ email }) } });
		expect((await read(call("/api/data", "", undefined, "GET", as("lead@example.com")))).role).toBe(
			"editor",
		);
		expect(
			(await read(call("/api/data", "", undefined, "GET", as("other@example.com")))).role,
		).toBe("committee");
		delete (env as { EDITORS?: string }).EDITORS;
		expect((await read(call("/api/data", "", undefined, "GET", as("lead@example.com")))).role).toBe(
			"committee",
		);
	});
});

describe("what each group sees", () => {
	const secret = "Hold the announcement";
	it("keeps votes, notes and names of editors from members and the public", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		await call(
			"/api/decisions/1",
			cookie,
			{ choice: "endorse", picks: ["Clover Meadowlark"], vote: "6-1", notes: secret },
			"PUT",
		);
		const committee = cookieOf(await login(await password(cookie, "committee")));
		expect(JSON.stringify(await read(call("/api/data", committee)))).toContain(secret);

		const member = cookieOf(await login(await password(cookie, "member")));
		await call("/api/setup/public", cookie, { on: true });
		for (const who of [member, ""]) {
			const d = await read(call("/api/data", who));
			expect(Object.keys(d).sort()).toEqual(["maps", "questions", "races", "role", "wording"]);
			for (const r of d.races) {
				expect(Object.keys(r).sort()).toEqual(["candidates", "id", "name", "short"]);
				for (const c of r.candidates)
					for (const k of Object.keys(c))
						expect(["name", "incumbent", "responded", "answers"]).toContain(k);
			}
			const text = JSON.stringify(d);
			for (const s of [secret, "6-1", "Ed Itor", "example.com"]) expect(text).not.toContain(s);
			for (const p of ["/api/setup", "/api/setup/backup", "/api/setup/decisions", "/setup"])
				expect((await call(p, who)).status).toBe(403);
			expect((await call("/api/decisions/1", who, { choice: "none" }, "PUT")).status).toBe(403);
		}
		expect((await call("/api/decisions/1", committee, { choice: "none" }, "PUT")).status).toBe(403);
	});
	it("shows the committee the same thing members get when they switch views", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		await call("/api/decisions/1", cookie, { choice: "none", notes: secret }, "PUT");
		const member = cookieOf(await login(await password(cookie, "member")));
		const preview = await read(call("/api/data?view=public", cookie));
		expect(preview).toEqual({ ...(await read(call("/api/data", member))), preview: true });
		expect(JSON.stringify(preview)).not.toContain(secret);
	});
	it("never shows members the made-up sample, and can't go public without answers", async () => {
		const { cookie } = await claim();
		const member = cookieOf(await login(await password(cookie, "member")));
		expect((await call("/api/data", member)).status).toBe(404);
		expect((await call("/api/setup/public", cookie, { on: true })).status).toBe(400);
		expect((await call("/api/data")).status).toBe(401);
	});
});

describe("importing", () => {
	it("guesses the columns, leaves out contact details and keeps the latest answers", async () => {
		const { cookie } = await claim();
		const r = await read(importSmall(cookie));
		expect(r).toMatchObject({
			saved: true,
			responses: 2,
			leftOut: ["Email"],
			repeats: ["Clover Meadowlark"],
		});
		const d = await read(call("/api/data", cookie));
		expect(d.isSample).toBe(false);
		expect(d.races.map((x: Any) => x.id)).toEqual(["1", "2"]);
		expect(JSON.stringify(d)).toContain("New answer");
		expect(JSON.stringify(d)).not.toMatch(/Old answer|example\.com/);
	});
	it("starts the candidate list from the responses", async () => {
		const { cookie } = await claim();
		const r = await read(call("/api/setup/import", cookie, { csv }));
		expect(r.roster).toContain("1st District, Clover Meadowlark"); // some people typed "1"
		expect(r.roster).toMatch(/^District 2, /m);
		expect(r.races.filter((x: Any) => x.id === "1")).toHaveLength(1);
		expect(r.saved).toBe(false);
	});
	it("asks about names it doesn't know, then remembers", async () => {
		const { cookie } = await claim();
		const more =
			small + "\n12/13/2026 9:00:00,Mossy F.,2,,Hi,Yes\n12/13/2026 9:00:00,Test,9,,x,Yes";
		const r = await read(importSmall(cookie, { csv: more }));
		expect(r.saved).toBe(false);
		expect(r.problems.map((p: Any) => p.name)).toEqual(["Mossy F.", "Test"]);
		const matches = { [r.problems[0].key]: "2|Moss Fernwood", [r.problems[1].key]: "" };
		const ok = await read(importSmall(cookie, { csv: more, mapping: { ...r.mapping, matches } }));
		expect(ok).toMatchObject({ saved: true, responses: 3 });
		expect((await read(call("/api/setup", cookie))).mapping.matches).toEqual(matches);
	});
	it("won't drop a candidate who already has a decision", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		await call(
			"/api/decisions/1",
			cookie,
			{ choice: "endorse", picks: ["Clover Meadowlark"] },
			"PUT",
		);
		const r = await read(
			importSmall(cookie, {
				roster: "2nd District, Juniper Hollowell",
				csv: small
					.split("\n")
					.filter((l) => !/Clover/.test(l))
					.join("\n"),
			}),
		);
		expect(r).toMatchObject({ saved: false, lost: ["1st District (Clover Meadowlark)"] });
	});
	it("reads other forms' files: no times, semicolons, names with letters for ids", async () => {
		const { cookie } = await claim();
		const r = await read(
			call("/api/setup/import", cookie, {
				csv: "Candidate name;Office;Why?\nPat Lee;Mayor;Because",
				save: true,
			}),
		);
		expect(r).toMatchObject({ saved: true, races: [{ id: "mayor" }] });
	});
	it("explains a bad file", async () => {
		const { cookie } = await claim();
		expect((await call("/api/setup/import", cookie, { csv: "just one line" })).status).toBe(400);
		const r = await call("/api/setup/import", cookie, { csv: 'a,"b\n1,2' });
		expect(r.status).toBe(400);
		expect((await read(r)).error).toMatch(/quoted/);
	});
});

describe("decisions, maps and upkeep", () => {
	it("checks a decision before saving it", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		const put = (id: string, b: unknown) => call("/api/decisions/" + id, cookie, b, "PUT");
		const bad = [
			{ choice: "endorse", picks: [] },
			{ choice: "endorse", picks: ["Nobody Atall"] },
			{ choice: "endorse", picks: ["Hazel Thicketson"] }, // didn't answer
			{ choice: "endorse", picks: ["Clover Meadowlark", "Clover Meadowlark"] },
			{ choice: "maybe" },
		];
		for (const b of bad) expect((await put("1", b)).status).toBe(400);
		expect((await put("99", { choice: "none" })).status).toBe(404);
		await call("/api/setup/settings", cookie, { requireQuestionnaire: false, maxPicks: 3 });
		expect(
			(
				await put("2", {
					choice: "endorse",
					picks: ["Ash Birchgrove", "Juniper Hollowell", "Moss Fernwood"],
				})
			).status,
		).toBe(200);
	});
	it("saves boundaries for known races, and refuses other coordinate systems", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		const ring = [
			[
				[-87, 41],
				[-87, 42],
				[-86, 42],
				[-87, 41],
			],
		];
		const shapes = {
			1: { type: "Polygon", coordinates: ring },
			77: { type: "Polygon", coordinates: ring },
		};
		expect(await read(call("/api/setup/maps", cookie, { shapes, credit: "Census" }))).toEqual({
			races: ["1"],
		});
		expect((await read(call("/api/map/1", cookie))).coordinates).toEqual(ring);
		expect((await call("/api/map/1")).status).toBe(401);
		const feet = {
			1: {
				type: "Polygon",
				coordinates: [
					[
						[1176000, 1900000],
						[1176100, 1900000],
						[1176100, 1900100],
						[1176000, 1900000],
					],
				],
			},
		};
		expect((await call("/api/setup/maps", cookie, { shapes: feet })).status).toBe(400);
	});
	it("backs up everything except passwords, and deletes only when confirmed", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		await call("/api/decisions/1", cookie, { choice: "none", notes: "x" }, "PUT");
		const b = await read(call("/api/setup/backup", cookie));
		expect(b.log).toHaveLength(1);
		expect(JSON.stringify(b)).not.toMatch(/hashes|secret/);
		await call(
			"/api/decisions/2",
			cookie,
			{ choice: "endorse", picks: ["Juniper Hollowell"], notes: '=1+1, "ok"' },
			"PUT",
		);
		const sheet = await (await call("/api/setup/decisions", cookie)).text();
		expect(sheet).toContain('"2nd District","Endorse","Juniper Hollowell","","\'=1+1, ""ok"""');
		expect((await call("/api/setup/delete", cookie, { confirm: "yes" })).status).toBe(400);
		expect((await call("/api/setup/delete", cookie, { confirm: "delete everything" })).status).toBe(
			200,
		);
		expect((await call("/api/data", cookie)).status).toBe(403);
	});
	it("keeps settings from breaking out of the page", async () => {
		const { cookie } = await claim();
		await call("/api/setup/settings", cookie, {
			title: "</script><script>alert(1)</script>",
			colors: { primary: "red;}" },
		});
		const page = await (await call("/", cookie)).text();
		expect(page).not.toContain("<script>alert(1)");
		expect(page).not.toContain("red;}");
	});
});

describe("interviews, photos and restoring", () => {
	const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
	const put = (path: string, cookie: string, body: unknown) => call(path, cookie, body, "PUT");

	it("keeps the interview list and the names separate, for editors only", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		const committee = cookieOf(await login(await password(cookie, "committee")));
		await Promise.all([
			put("/api/interviews/2", cookie, { candidates: ["Moss Fernwood"] }),
			put("/api/interviews/2", cookie, { participants: "Pat, Lee" }),
		]);
		const { interviews } = await read(call("/api/data", committee));
		expect(interviews).toMatchObject([
			{ race: "2", candidates: ["Moss Fernwood"], participants: "Pat, Lee", updated_by: "Ed Itor" },
		]);
		expect((await put("/api/interviews/2", cookie, { candidates: ["Nobody"] })).status).toBe(400);
		expect((await put("/api/interviews/9", cookie, { participants: "x" })).status).toBe(404);
		expect((await put("/api/interviews/2", committee, { participants: "x" })).status).toBe(403);
	});

	it("shows photos to the committee and nobody else", async () => {
		const { cookie } = await claim();
		const photo = { race: "1", name: "Clover Meadowlark", image: jpeg };
		expect((await put("/api/photo", cookie, photo)).status).toBe(400); // still the sample
		await importSmall(cookie);
		expect((await put("/api/photo", cookie, photo)).status).toBe(200);
		for (const image of ["data:image/svg+xml;base64,AAAA", "data:image/jpeg;base64,PHN2Zz4=", 5])
			expect((await put("/api/photo", cookie, { ...photo, image })).status).toBe(400);
		const where = "/api/photo/1?name=Clover%20Meadowlark";
		const res = await call(where, cookie);
		expect(res.headers.get("Content-Type")).toBe("image/jpeg");
		expect([...new Uint8Array(await res.arrayBuffer()).slice(0, 2)]).toEqual([0xff, 0xd8]);
		await put("/api/interviews/1", cookie, { participants: "Secret Name" });
		const member = cookieOf(await login(await password(cookie, "member")));
		expect((await call(where, member)).status).toBe(404);
		expect((await put("/api/photo", member, photo)).status).toBe(403);
		for (const p of ["/api/data", "/api/data?view=public"])
			expect(await (await call(p, member)).text()).not.toMatch(/photo|interview|Secret Name/);
		await put("/api/photo", cookie, { ...photo, image: null });
		expect((await call(where, cookie)).status).toBe(404);
	});

	it("clears practice decisions at the first import, and only then", async () => {
		const { cookie } = await claim();
		await call("/api/decisions/1", cookie, { choice: "none", notes: "practice" }, "PUT");
		expect((await read(importSmall(cookie))).saved).toBe(true);
		expect((await read(call("/api/data", cookie))).decisions).toEqual([]);
		await call("/api/decisions/1", cookie, { choice: "none", notes: "real" }, "PUT");
		await importSmall(cookie);
		expect((await read(call("/api/data", cookie))).decisions).toHaveLength(1);
	});

	it("puts a backup back on a new site, and keeps the new site's password", async () => {
		const first = await claim();
		await importSmall(first.cookie);
		await call("/api/setup/settings", first.cookie, { title: "Test Group", maxPicks: 3 });
		await call("/api/decisions/1", first.cookie, { choice: "none", notes: "one" }, "PUT");
		await call(
			"/api/decisions/1",
			first.cookie,
			{ choice: "endorse", picks: ["Clover Meadowlark"] },
			"PUT",
		);
		await put("/api/interviews/2", first.cookie, { candidates: ["Moss Fernwood"] });
		await put("/api/photo", first.cookie, { race: "1", name: "Clover Meadowlark", image: jpeg });
		const backup = await read(call("/api/setup/backup", first.cookie));
		await deleteEverything();
		const { cookie } = await claim();
		const r = await read(call("/api/setup/restore", cookie, { backup }));
		expect(r).toEqual({ races: 2, decisions: 1 });
		const again = await read(call("/api/setup/backup", cookie));
		// The log's row numbers carry on from before, so only those may differ.
		const plain = (b: Any) => ({ ...b, made: "", log: b.log.map((x: Any) => ({ ...x, id: 0 })) });
		expect(plain(again)).toEqual(plain(backup));
		expect(again.log.map((x: Any) => x.choice)).toEqual(["none", "endorse"]);
		expect((await call("/api/data", first.cookie)).status).toBe(401);
		// Another import still works, with the same columns and matches.
		expect((await read(importSmall(cookie))).saved).toBe(true);
	});

	it("refuses a file that isn't a backup, and changes nothing", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		const good = await read(call("/api/setup/backup", cookie));
		const badId = structuredClone(good);
		badId.questionnaires.races[0].id = '"><script>';
		const badMap = {
			...good,
			maps: { shapes: { 1: { type: "Polygon", coordinates: [[[9e5, 1]]] } } },
		};
		for (const backup of [{}, null, { questionnaires: { races: [] } }, badId, badMap])
			expect((await call("/api/setup/restore", cookie, { backup })).status).toBe(400);
		expect({ ...(await read(call("/api/setup/backup", cookie))), made: "" }).toEqual({
			...good,
			made: "",
		});
	});
});

describe("state legislatures", () => {
	const csv = [
		"Timestamp,Candidate name,Office sought,District,Why run?",
		"12/10/2026 9:00:00,Ada Fern,State Senate,2,A",
		"12/10/2026 9:00:00,Bo Reed,State House,2,B",
		"12/10/2026 9:00:00,Cy Moss,State House,2nd,C",
		"12/10/2026 9:00:00,Di Lark,State House,2A,D",
	].join("\n");
	it("keeps House and Senate districts with the same number apart", async () => {
		const { cookie } = await claim();
		const look = await read(call("/api/setup/import", cookie, { csv }));
		expect(look.mapping).toMatchObject({ raceColumn: "District", officeColumn: "Office sought" });
		expect(look.questions).toEqual(["Why run?"]);
		const save = { csv, mapping: look.mapping, roster: look.roster, save: true };
		expect((await read(call("/api/setup/import", cookie, save))).saved).toBe(true);
		const races = async () =>
			(await read(call("/api/data", cookie))).races.map((r: Any) => [
				r.id,
				r.name,
				r.candidates.map((c: Any) => c.name).join("+"),
			]);
		const first = await races();
		expect(first.map((r: Any) => r.slice(1))).toEqual([
			["State House District 2", "Bo Reed+Cy Moss"],
			["State House District 2A", "Di Lark"],
			["State Senate District 2", "Ada Fern"],
		]);
		expect(new Set(first.map((r: Any) => r[0])).size).toBe(3);
		await call("/api/setup/import", cookie, save);
		expect(await races()).toEqual(first);
	});
	it("asks about a blank chamber instead of guessing", async () => {
		const { cookie } = await claim();
		const r = await read(
			call("/api/setup/import", cookie, {
				csv: "Name,Chamber,District,Why?\nAda Fern,,2nd,A\nBo Reed,House,2,B",
			}),
		);
		expect(r.races.find((x: Any) => x.name === "House District 2").candidates).toHaveLength(1);
		expect(r.roster).toContain("Ada Fern");
		expect(r.problems.map((p: Any) => p.name)).toEqual(["Ada Fern"]);
	});
	it("asks when a bare number could be either chamber", async () => {
		const { cookie } = await claim();
		const r = await read(
			call("/api/setup/import", cookie, {
				csv: "Name,District,Why?\nAda Fern,2,A",
				roster: "Senate District 2, Ada Fern\nHouse District 2, Bo Reed",
			}),
		);
		expect(r.problems).toHaveLength(1);
	});
});

describe("endorsement rules", () => {
	it("uses a race's own limit, and leaves the other settings alone", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		await call("/api/setup/settings", cookie, { title: "Test Group", intro: "Hello" });
		const r = await read(
			call("/api/setup/settings", cookie, { maxPicks: 1, picksByRace: { 2: 2, "<b>": 3, 1: 0 } }),
		);
		expect(r.settings).toMatchObject({
			title: "Test Group",
			intro: "Hello",
			maxPicks: 1,
			picksByRace: { 2: 2 },
		});
		await call("/api/setup/settings", cookie, { requireQuestionnaire: false });
		const vote = (race: string, picks: string[]) =>
			call(`/api/decisions/${race}`, cookie, { choice: "endorse", picks }, "PUT");
		const one = ["Clover Meadowlark", "Hazel Thicketson"];
		expect((await vote("1", one)).status).toBe(400);
		expect((await vote("1", one.slice(1))).status).toBe(200);
		expect((await vote("2", ["Ash Birchgrove", "Juniper Hollowell"])).status).toBe(200);
		// Tighter rules keep both decisions and name the races that no longer fit.
		const tight = await read(
			call("/api/setup/settings", cookie, { picksByRace: {}, requireQuestionnaire: true }),
		);
		expect(tight.broken).toEqual(["1st District", "2nd District"]);
		expect((await read(call("/api/data", cookie))).decisions).toHaveLength(2);
	});
});

describe("languages", () => {
	const es = {
		languages: ["es", "xx"],
		siteWords: { es: { title: "Vecinos", nonsense: "x" }, xx: { title: "x" } },
		wording: {
			es: { races: { 1: "Primer distrito" }, questions: { "Why run?": "¿Por qué?", Gone: "x" } },
		},
	};
	it("offers Spanish, with the editors' own names first", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		const member = cookieOf(await login(await password(cookie, "member")));
		expect((await read(call("/api/data", member))).wording).toEqual({});
		const saved = await read(call("/api/setup/languages", cookie, es));
		expect(saved.languages).toEqual(["es"]);
		expect(saved.siteWords).toEqual({ es: { title: "Vecinos" } });
		const { wording, races } = await read(call("/api/data", member));
		expect(wording.es).toEqual({
			races: { 1: "Primer distrito", 2: "Distrito 2" },
			questions: { "Why run?": "¿Por qué?" },
		});
		expect(races[0].name).toBe("1st District");
		expect((await call("/api/setup/languages", member, es)).status).toBe(403);
	});
	it("gives the sign-in page Spanish words, but no questions or race names", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		await call("/api/setup/languages", cookie, es);
		const page = await (await call("/")).text();
		expect(page).toContain("Contraseña");
		expect(page).toContain("Vecinos");
		expect(page).not.toMatch(/Primer distrito|¿Por qué\?/);
	});
	it("keeps the wording through other saves, a new import and a restore", async () => {
		const { cookie } = await claim();
		await importSmall(cookie);
		await call("/api/setup/languages", cookie, es);
		await call("/api/setup/settings", cookie, { title: "Neighbors" });
		await importSmall(cookie);
		const backup = await read(call("/api/setup/backup", cookie));
		await deleteEverything();
		const again = await claim();
		await call("/api/setup/restore", again.cookie, { backup });
		const setup = await read(call("/api/setup", again.cookie));
		expect(setup.settings).toMatchObject({ title: "Neighbors", languages: ["es"] });
		expect(setup.settings.siteWords.es.title).toBe("Vecinos");
		expect(setup.wording.es.races[1]).toBe("Primer distrito");
	});
});
