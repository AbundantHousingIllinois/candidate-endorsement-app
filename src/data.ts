// Picks the files to show. Once data/questionnaires.json exists, everything comes from
// data/. Until then the app shows the made-up races in sample/. The two never mix.
import type { BallotStatus } from "./ballot.ts";

export interface Candidate {
	name: string;
	incumbent: boolean;
	responded: boolean;
	submitted?: string;
	late?: boolean;
	answers?: Record<string, string>;
}
export interface Race {
	id: string;
	name: string;
	short: string;
	candidates: Candidate[];
}
export interface Questionnaires {
	generated: string;
	questions: { col: number; num: string; text: string; label: string; kind: "choice" | "text" }[];
	races: Race[];
}

const own = import.meta.glob("../data/*.json", { eager: true, import: "default" });
const sample = import.meta.glob("../sample/*.json", { eager: true, import: "default" });

export const isSample = !own["../data/questionnaires.json"];
// Every file except questionnaires.json is optional. A missing one hides its section.
const read = (name: string) =>
	(isSample ? sample[`../sample/${name}`] : own[`../data/${name}`]) ?? null;

export const questionnaires = read("questionnaires.json") as Questionnaires;
export const finance = read("finance.json");
export const results = read("results.json");
export const ballotStatus = read("ballot_status.json") as BallotStatus | null;
