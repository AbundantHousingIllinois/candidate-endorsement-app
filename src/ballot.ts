// Ballot status (petition challenges, removals, withdrawals) for the footnote marks.
// data/ballot_status.json can list every candidate. This picks out the entries that belong
// to candidates who can be endorsed, so someone who submits a questionnaire later gets
// their mark without another edit.
export interface Challenged {
	race: string;
	name: string;
	aliases?: string[];
	cases?: string[];
	expected: string;
	nextStep: string;
}
export interface OffBallot {
	race: string;
	name: string;
	aliases?: string[];
	how: string;
}
export interface BallotStatus {
	asOf: string;
	source: string;
	sourceUrl: string;
	expected: Record<string, string>;
	challenged: Challenged[];
	offBallot: OffBallot[];
}
interface Race {
	id: string;
	candidates: { name: string; eligible: boolean }[];
}
export interface Mark {
	name: string;
	status: "challenged" | "off";
	note: string;
}

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);
// Each row is one first name and the short forms it goes by.
const NICKNAMES = [
	["anthony", "tony"],
	["daniel", "dan", "danny"],
	["deborah", "deb", "debbie"],
	["edward", "eddie", "ed"],
	["james", "jim", "jimmy"],
	["jonathan", "jon"],
	["joshua", "josh"],
	["michael", "mike"],
	["nathan", "nathaniel", "nate"],
	["nicole", "nikki"],
	["richard", "rich", "rick"],
	["samuel", "sam"],
	["theodore", "ted", "teddy"],
	["william", "will", "bill", "billy"],
];

const words = (s: string) =>
	s
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[.'’]/g, "")
		.split(/[^a-z]+/)
		.filter((t) => t && !SUFFIXES.has(t));

// The last name, and every first name the person goes by: the first full word
// (skipping initials) plus any nickname in quotes. Middle names are ignored.
function parse(name: string) {
	const quoted = [...name.matchAll(/["“”]([^"“”]+)["“”]/g)].flatMap((m) => words(m[1]));
	const main = words(name.replace(/["“”][^"“”]+["“”]/g, " "));
	const last = main.pop() ?? "";
	const first = main.find((t) => t.length > 1);
	return { last, firsts: first ? [first, ...quoted] : quoted };
}

export function sameName(a: string, b: string): boolean {
	const x = parse(a);
	const y = parse(b);
	if (!x.last || x.last !== y.last) return false;
	return x.firsts.some((p) =>
		y.firsts.some((q) => p === q || NICKNAMES.some((n) => n.includes(p) && n.includes(q))),
	);
}

// The case numbers in brackets, unless the next step already names them all.
const caseList = (e: Challenged) =>
	!e.cases || e.cases.every((c) => e.nextStep.includes(c)) ? "" : ` (${e.cases.join(", ")})`;

// Marks by race id. Only races with a marked candidate have an entry.
// A name that fits more than one person or more than one entry gets no mark.
export function ballotMarks(races: Race[], status: BallotStatus): Record<string, Mark[]> {
	const entries = [
		...status.challenged.map((e) => ({
			...e,
			status: "challenged" as const,
			note: `petition challenged. Decision expected ${status.expected[e.expected] ?? e.expected}. ${e.nextStep}${caseList(e)}.`,
		})),
		...status.offBallot.map((e) => ({
			...e,
			status: "off" as const,
			note: e.how === "withdrew" ? "withdrew from the ballot." : "removed from the ballot.",
		})),
	];
	const out: Record<string, Mark[]> = {};
	for (const race of races) {
		const here = entries.filter((e) => e.race === race.id);
		const fits = (e: (typeof here)[number], name: string) =>
			[e.name, ...(e.aliases ?? [])].some((n) => sameName(n, name));
		const marks = race.candidates.flatMap((c): Mark[] => {
			if (!c.eligible) return [];
			const found = here.filter((e) => fits(e, c.name));
			if (found.length !== 1 || race.candidates.filter((x) => fits(found[0], x.name)).length !== 1)
				return [];
			return [{ name: c.name, status: found[0].status, note: found[0].note }];
		});
		if (marks.length) out[race.id] = marks;
	}
	return out;
}
