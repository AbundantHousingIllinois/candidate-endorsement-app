// The made-up sample the app shows until someone imports real answers, and the optional
// extra sections. Real answers live in the database, never in this repository.
import type { BallotStatus } from "./ballot.ts";
import sampleQuestionnaires from "../sample/questionnaires.json";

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

export const sampleData = sampleQuestionnaires as unknown as Questionnaires;
// Optional files. A missing one hides its section. The sample's never mix with real answers.
export const extras = (isSample: boolean) => {
	const read = (f: string) => (isSample ? sample[`../sample/${f}`] : own[`../data/${f}`]) ?? null;
	return {
		finance: read("finance.json"),
		results: read("results.json"),
		ballotStatus: read("ballot_status.json") as BallotStatus | null,
	};
};
