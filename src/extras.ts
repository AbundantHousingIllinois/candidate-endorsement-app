import type { Questionnaires, Race } from "./data.ts";
import type { Decision } from "./store.ts";

// One per race with an interview: who's being interviewed, and who from the group takes part.
export interface Interview {
	candidates: string[];
	participants?: string;
	updated_by: string;
	updated_at: string;
}
/** Leaves out candidates who are no longer on the list. */
export const currentInterviews = (all: Record<string, Interview>, races: Race[]) =>
	races.flatMap((r) => {
		const i = all[r.id];
		if (!i) return [];
		const candidates = (i.candidates ?? []).filter((n) => r.candidates.some((c) => c.name === n));
		return [{ race: r.id, ...i, candidates, participants: i.participants ?? "" }];
	});

// The browser shrinks photos to small square JPEGs before sending them.
export const isPhoto = (v: unknown): v is string =>
	typeof v === "string" &&
	v.length <= 200_000 &&
	/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v);
export const photoBytes = (dataUrl: string) =>
	Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0));

// --- Reading a backup file. It may have been edited, so every field is checked. ---

const ID = /^[a-z0-9-]{1,60}$/;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown): Record<string, unknown>[] =>
	Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
const known = (id: unknown): id is string => typeof id === "string" && ID.test(id);

export function readQuestionnaires(v: unknown): Questionnaires | null {
	const q = (v ?? {}) as Record<string, unknown>;
	const questions = list(q.questions).map((x) => ({
		col: Math.round(Number(x.col)),
		num: text(x.num, 10),
		text: text(x.text, 5000),
		label: text(x.label, 5000),
		kind: x.kind === "choice" ? ("choice" as const) : ("text" as const),
	}));
	const races = list(q.races).map((r) => ({
		id: known(r.id) ? r.id : "",
		name: text(r.name, 200),
		short: text(r.short, 200),
		candidates: list(r.candidates).map((c) => ({
			name: text(c.name, 200),
			incumbent: c.incumbent === true,
			responded: c.responded === true,
			...(typeof c.submitted === "string" ? { submitted: text(c.submitted, 60) } : {}),
			...(typeof c.late === "boolean" ? { late: c.late } : {}),
			...(c.answers && typeof c.answers === "object"
				? {
						answers: Object.fromEntries(
							Object.entries(c.answers)
								.filter(([k]) => /^\d+$/.test(k))
								.map(([k, a]) => [k, text(a, 100_000)]),
						),
					}
				: {}),
		})),
	}));
	const fine =
		races.length &&
		questions.every((x) => Number.isFinite(x.col)) &&
		races.every((r) => r.id && r.name && r.candidates.every((c) => c.name));
	return fine ? { generated: text(q.generated, 60), questions, races } : null;
}

export const readDecisions = (v: unknown): Decision[] =>
	list(v)
		.filter((d) => known(d.race))
		.map((d) => ({
			race: d.race as string,
			choice: d.choice === "none" || d.choice === "endorse" ? d.choice : null,
			picks: Array.isArray(d.picks) ? d.picks.filter((p) => typeof p === "string") : [],
			vote: text(d.vote, 200) || null,
			notes: text(d.notes, 5000) || null,
			updated_by: text(d.updated_by, 200) || null,
			updated_at: text(d.updated_at, 40) || null,
		}));

export const readInterviews = (v: unknown): Record<string, Interview> =>
	Object.fromEntries(
		Object.entries((v ?? {}) as Record<string, Partial<Interview>>)
			.filter(([id, i]) => known(id) && i && typeof i === "object")
			.map(([id, i]) => [
				id,
				{
					candidates: Array.isArray(i.candidates)
						? i.candidates.filter((n) => typeof n === "string")
						: [],
					...(typeof i.participants === "string"
						? { participants: text(i.participants, 2000) }
						: {}),
					updated_by: text(i.updated_by, 200),
					updated_at: text(i.updated_at, 40),
				},
			]),
	);

export const readPhotos = (v: unknown): Record<string, string> =>
	Object.fromEntries(
		Object.entries((v ?? {}) as Record<string, unknown>).filter(
			(e): e is [string, string] => known(e[0].split(":")[0]) && isPhoto(e[1]),
		),
	);
