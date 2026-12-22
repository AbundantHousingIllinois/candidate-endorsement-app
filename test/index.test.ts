import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import worker from "../src/index.ts";

// These run on the sample data, or on your own once data/questionnaires.json exists,
// so they read the race and candidate names from the app instead of fixing them here.
interface Data {
	canEdit: boolean;
	races: { id: string; candidates: { name: string; eligible: boolean }[] }[];
	decisions: { race: string; slate: string; pick1: string | null; updated_by: string }[];
}
const call = (path: string, init?: RequestInit, email = "lead@example.com") =>
	worker.fetch(new Request("https://example.com" + path, init), env, {
		access: { getIdentity: async () => ({ email }) },
	} as unknown as ExecutionContext);
const put = (race: string, body: unknown, email?: string) =>
	call(
		"/api/decisions/" + race,
		{ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
		email,
	);
const load = async (email?: string) =>
	(await call("/api/data", undefined, email)).json() as Promise<Data>;

beforeEach(() => {
	(env as { EDITORS?: string }).EDITORS = "Lead@example.com, other@example.com";
});

describe("sign-in", () => {
	it.each(["/", "/api/data"])("refuses %s without Cloudflare Access", async (path) => {
		const response = await exports.default.fetch("https://example.com" + path);
		expect(response.status).toBe(403);
	});

	it("shows the page without the import settings", async () => {
		const page = await (await call("/")).text();
		expect(page).not.toContain('"__APP_CONFIG__"');
		expect(page).not.toContain("lateExceptions");
	});
});

describe("decisions", () => {
	it("saves an editor's decision", async () => {
		const race = (await load()).races.find((r) => r.candidates.some((c) => c.eligible))!;
		const pick1 = race.candidates.find((c) => c.eligible)!.name;
		expect((await put(race.id, { slate: "one", pick1 })).status).toBe(200);
		expect((await load()).decisions).toContainEqual(
			expect.objectContaining({
				race: race.id,
				slate: "one",
				pick1,
				updated_by: "lead@example.com",
			}),
		);
	});

	it("turns away people who aren't editors", async () => {
		const { races, canEdit } = await load("viewer@example.com");
		expect(canEdit).toBe(false);
		expect((await put(races[0].id, { slate: "none" }, "viewer@example.com")).status).toBe(403);
	});

	it("turns everyone away when EDITORS isn't set", async () => {
		delete (env as { EDITORS?: string }).EDITORS;
		expect((await put("1", { slate: "none" })).status).toBe(403);
	});

	it("rejects bad choices", async () => {
		const { races } = await load();
		expect((await put(races[0].id, { slate: "one", pick1: "Nobody Atall" })).status).toBe(400);
		expect((await put(races[0].id, { slate: "one" })).status).toBe(400);
		expect((await put(races[0].id, null)).status).toBe(400);
		expect((await put("no-such-race", { slate: "none" })).status).toBe(404);
	});
});
