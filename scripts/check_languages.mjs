// Every fixed phrase on the pages needs a translation in each language file, with the same
// {placeholders}. Without one, readers would see English in the middle of a page.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
const phrases = new Set();
const page = read("page.html");
for (const m of page.matchAll(/\bt\(/g)) {
	// Read the first argument: up to a comma or the closing bracket, outside quotes.
	let i = m.index + 2,
		depth = 0,
		arg = "";
	for (let quote = ""; i < page.length; i++) {
		const c = page[i];
		if (quote) {
			if (c === "\\") arg += page[i++];
			else if (c === quote) quote = "";
		} else if (c === '"' || c === "`") quote = c;
		else if ("([{".includes(c)) depth++;
		else if (")]}".includes(c) && depth-- === 0) break;
		else if (c === "," && depth === 0) break;
		arg += page[i];
	}
	const shown = arg.includes("?") ? arg.replace(/^[^?]*\?(?=\s)/, "") : arg;
	for (const [s] of (/^\s*"/.test(arg) ? arg : shown).matchAll(/"(?:[^"\\]|\\.)*"/g))
		phrases.add(JSON.parse(s));
}
for (const m of read("login.html").matchAll(/<(\w+)[^>]*\bdata-t\b[^>]*>([^<]+)</g))
	phrases.add(m[2].trim());
// The practice data's headings and notes, so the practice site is all in one language.
const sample = (f) => JSON.parse(readFileSync(new URL("../sample/" + f, import.meta.url), "utf8"));
const { title, largeLabel, raisedSinceLabel, note } = sample("finance.json");
const past = sample("results.json");
for (const s of [title, largeLabel, raisedSinceLabel, note, past.title, past.note, past.source])
	phrases.add(s);
for (const rounds of Object.values(past.races)) for (const r of rounds) phrases.add(r.title);
assert.ok(phrases.size > 120, `found only ${phrases.size} phrases`);

const holes = (s) =>
	(s.match(/\{\w+\}/g) ?? [])
		.filter((x) => !/one|many/.test(x))
		.sort()
		.join();
const tags = (s) => (s.match(/<[^>]+>/g) ?? []).join();
for (const f of readdirSync(new URL("../src/lang", import.meta.url))) {
	const { text, raceNames, locale } = JSON.parse(read("lang/" + f));
	const missing = [...phrases].filter((p) => !text[p]);
	assert.deepEqual(missing, [], `${f} is missing these phrases`);
	for (const [en, other] of Object.entries(text)) {
		assert.equal(holes(other), holes(en), `${f}: placeholders differ in "${en}"`);
		assert.equal(tags(other), tags(en), `${f}: tags differ in "${en}"`);
	}
	for (const [pattern] of raceNames) new RegExp(pattern);
	assert.ok(Intl.DateTimeFormat.supportedLocalesOf(locale).length, `${f}: unknown locale`);
	console.log(`${f}: all ${phrases.size} phrases translated`);
}
