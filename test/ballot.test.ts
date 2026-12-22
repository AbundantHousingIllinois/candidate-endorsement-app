import { describe, expect, it } from "vite-plus/test";
import sample from "../sample/ballot_status.json";
import { ballotMarks, sameName } from "../src/ballot.ts";

// A fixed sample, so editing the sample files never breaks these tests.
const status = {
	asOf: "2026-12-21",
	source: "Board",
	sourceUrl: "https://example.com",
	expected: { DEC22: "Dec 22 Board meeting", JAN: "January (estimate)" },
	challenged: [
		{ race: "2", name: "Robin Harper", cases: ["012"], expected: "JAN", nextStep: "No date set" },
		{
			race: "6",
			name: "William E. Stone",
			cases: ["053"],
			expected: "JAN",
			nextStep: "No date set",
		},
		{
			race: "7",
			name: "Quill Franklin",
			cases: ["059"],
			expected: "DEC22",
			nextStep: "On Board agenda",
		},
		{
			race: "7",
			name: "Samuel C. Embers",
			cases: ["072", "075"],
			expected: "JAN",
			nextStep: "072 on Dec 22 agenda; 075 hearing Dec 31",
		},
		{
			race: "32",
			name: "Jonathan Riverstone",
			cases: ["033", "045"],
			expected: "DEC22",
			nextStep: "Both cases on Board agenda",
		},
	],
	offBallot: [
		{ race: "8", name: "Jimmy Dale Woods", aliases: ["Jaye Woods"], how: "withdrew" },
		{ race: "8", name: "Olive Pond", how: "removed" },
	],
};

const race = (n: number, ...candidates: [string, boolean][]) => ({
	id: String(n),
	candidates: candidates.map(([name, eligible]) => ({ name, eligible })),
});

describe("name matching", () => {
	it.each([
		["William E. Stone", "William Stone"],
		["Glen Petals Jr.", "Glen Petals"],
		["Cora C. Vale", "Cora C Vale"],
		['James "Bear" Hill', "Bear Hill"],
		['M. Aurelia "Tammy" Chavez', "Tammy Chávez"],
		["William Stone", "Bill Stone"],
		["Rosa García López", "Rosa Garcia Lopez"],
	])("%s is %s", (a, b) => expect(sameName(a, b)).toBe(true));

	it.each([
		["Andre Lake", "Kira Lake"],
		["Mary Easton", "Maria Easton"],
		["Curtis S. Long Bay", "S Bay"],
	])("%s isn't %s", (a, b) => expect(sameName(a, b)).toBe(false));

	it("needs the same race", () => {
		expect(ballotMarks([race(1, ["Robin Harper", true])], status)).toEqual({});
	});

	it("leaves a name that fits two candidates unmarked", () => {
		expect(ballotMarks([race(6, ["William Stone", true], ["Bill Stone", true])], status)).toEqual(
			{},
		);
	});
});

describe("marks", () => {
	it("wait until a challenged candidate can be endorsed", () => {
		expect(
			ballotMarks([race(7, ["Quill Franklin", false], ["Gregory Moss", true])], status),
		).toEqual({});
		expect(
			ballotMarks([race(7, ["Quill Franklin", true], ["Gregory Moss", true])], status),
		).toEqual({
			7: [
				{
					name: "Quill Franklin",
					status: "challenged",
					note: "petition challenged. Decision expected Dec 22 Board meeting. On Board agenda (059).",
				},
			],
		});
	});

	it("cover only races with a marked respondent", () => {
		const marks = ballotMarks(
			[race(1, ["Daniel La Rosa", true]), race(8, ["Jaye Woods", true], ["Olive Pond", true])],
			status,
		);
		expect(marks).toEqual({
			8: [
				{ name: "Jaye Woods", status: "off", note: "withdrew from the ballot." },
				{ name: "Olive Pond", status: "off", note: "removed from the ballot." },
			],
		});
	});

	it("say when a date is an estimate, and give the case numbers once", () => {
		const note = (n: number, name: string) =>
			ballotMarks([race(n, [name, true])], status)[n][0].note;
		expect(note(32, "Jonathan Riverstone")).toBe(
			"petition challenged. Decision expected Dec 22 Board meeting. Both cases on Board agenda (033, 045).",
		);
		expect(note(7, "Samuel Embers")).toBe(
			"petition challenged. Decision expected January (estimate). 072 on Dec 22 agenda; 075 hearing Dec 31.",
		);
	});
});

describe("sample/ballot_status.json", () => {
	it("has valid entries", () => {
		expect(sample.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		for (const e of sample.challenged) expect(Object.keys(sample.expected)).toContain(e.expected);
		for (const e of sample.offBallot) expect(["removed", "withdrew"]).toContain(e.how);
	});
});
