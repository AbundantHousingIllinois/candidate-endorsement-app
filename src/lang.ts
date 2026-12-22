// Other languages. Each file in src/lang has the app's words in one language, so adding a
// language means adding a file. Editors turn languages on and write their own names for
// races, questions and titles on the Setup page.
import type { Questionnaires } from "./data.ts";

interface Language {
	name: string;
	english: string;
	locale: string;
	/** What people call one race and several: "district" to ["distrito", "distritos"]. */
	races: Record<string, [string, string]>;
	/** Names of races that can be worked out, as [pattern, replacement]. */
	raceNames: [string, string][];
	text: Record<string, string>;
}
export const SITE_FIELDS = ["title", "subtitle", "intro", "one", "many", "prefix", "tag"] as const;
export type SiteWords = Partial<Record<(typeof SITE_FIELDS)[number], string>>;
/** An editor's own wording for one language. Questions are looked up by their original text. */
export interface Wording {
	races: Record<string, string>;
	questions: Record<string, string>;
}

const files = import.meta.glob("./lang/*.json", { eager: true, import: "default" });
export const LANGUAGES: Record<string, Language> = Object.fromEntries(
	Object.entries(files).map(([f, v]) => [f.slice(7, -5), v as Language]),
);

export const raceName = (lang: string, name: string): string | null => {
	for (const [pattern, to] of LANGUAGES[lang].raceNames) {
		const re = new RegExp(`^${pattern}$`, "i");
		if (re.test(name)) return name.replace(re, to);
	}
	return null;
};
const on = (languages: string[] | undefined) =>
	(languages ?? []).filter((l) => Object.hasOwn(LANGUAGES, l));

/** For the pages: the words of each language that's turned on. */
export const pageLanguages = (languages: string[], site: Record<string, SiteWords>) =>
	Object.fromEntries(
		on(languages).map((l) => {
			const { name, locale, races, text } = LANGUAGES[l];
			return [l, { name, locale, races, text, site: site?.[l] ?? {} }];
		}),
	);
/** For the data: the names of races and questions, leaving out any that no longer exist. */
export function dataWording(
	languages: string[],
	own: Record<string, Wording> | null,
	q: Pick<Questionnaires, "questions" | "races">,
): Record<string, Wording> {
	const texts = new Set(q.questions.flatMap((x) => [x.text, x.label]));
	return Object.fromEntries(
		on(languages).map((l) => [
			l,
			{
				races: Object.fromEntries(
					q.races.flatMap((r) => {
						const name = own?.[l]?.races[r.id] || raceName(l, r.name);
						return name ? [[r.id, name]] : [];
					}),
				),
				questions: Object.fromEntries(
					Object.entries(own?.[l]?.questions ?? {}).filter(([k]) => texts.has(k)),
				),
			},
		]),
	);
}

const words = (v: unknown, max: number, keyOk: (k: string) => boolean) =>
	Object.fromEntries(
		Object.entries((v ?? {}) as Record<string, unknown>).flatMap(([k, x]) => {
			const text = typeof x === "string" ? x.trim().slice(0, max) : "";
			return keyOk(k) && text ? [[k, text]] : [];
		}),
	);
/** Checks what the Setup page or a backup sends. */
export function readLanguages(b: Record<string, unknown>) {
	const known = (v: unknown) =>
		Object.entries((v ?? {}) as Record<string, Record<string, unknown>>).filter(
			([l, x]) => Object.hasOwn(LANGUAGES, l) && x && typeof x === "object",
		);
	return {
		languages: on(Array.isArray(b.languages) ? [...new Set(b.languages as string[])] : []),
		siteWords: Object.fromEntries(
			known(b.siteWords).map(([l, x]) => [
				l,
				words(x, 1000, (k) => (SITE_FIELDS as readonly string[]).includes(k)) as SiteWords,
			]),
		),
		wording: Object.fromEntries(
			known(b.wording).map(([l, x]) => [
				l,
				{
					races: words(x.races, 200, (k) => /^[a-z0-9-]{1,60}$/.test(k)),
					questions: words(x.questions, 5000, () => true),
				},
			]),
		) as Record<string, Wording>,
	};
}
