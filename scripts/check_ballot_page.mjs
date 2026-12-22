// Runs the page's own script with made-up data and a stand-in DOM, and checks where
// the ballot status marks and note show up.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../src/page.html", import.meta.url), "utf8");
const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const APP_CONFIG = {
	...JSON.parse(readFileSync(new URL("../config.json", import.meta.url), "utf8")),
	incumbentPrefix: "Cllr. ",
	lang: {
		es: {
			...JSON.parse(readFileSync(new URL("../src/lang/es.json", import.meta.url), "utf8")),
			site: { title: "Vecinos" },
		},
	},
};

const stub = () => ({
	innerHTML: "",
	textContent: "",
	value: "",
	options: [],
	style: {},
	classList: { toggle() {} },
	querySelectorAll: () => [],
	querySelector: () => null,
	addEventListener() {},
});
const els = {};
const document = {
	documentElement: { style: { setProperty() {} } },
	querySelector: (s) => (s === "#qs" || s.startsWith("input") ? null : (els[s] ??= stub())),
	querySelectorAll: () => [],
	addEventListener() {},
	getElementById: () => null,
};
const window = { APP_CONFIG, addEventListener() {}, scrollTo() {} };
const location = { hash: "", pathname: "/", search: "" };
const ctx = vm.createContext({
	document,
	window,
	location,
	navigator: { languages: ["fr-FR", "en-US"] },
	localStorage: { getItem: () => null, setItem() {} },
	URL,
	history: {},
	console,
	setTimeout,
	URLSearchParams,
	clearTimeout,
	sessionStorage: { removeItem() {} },
	fetch: () => new Promise(() => {}),
});
vm.runInContext(code, ctx);

const person = (name, responded, incumbent = false) => ({
	name,
	responded,
	eligible: responded,
	incumbent,
	submitted: "Dec 1",
	answers: { 4: "Placeholder" },
});
const data = {
	role: "editor",
	viewer: "x@example.com",
	canEdit: true,
	generated: "Dec 21, 2026",
	questions: [{ col: 4, num: "1", text: "Placeholder?", label: "Placeholder?", kind: "text" }],
	races: [
		{ id: "1", name: "1st District", short: "1st", candidates: [person("Clear One", true, true)] },
		{
			id: "2",
			name: "2nd District",
			short: "2nd",
			candidates: [
				person("Pat Challenged", true, true),
				person("Off Person", true),
				person("Clear Two", true),
			],
		},
	],
	ballot: {
		asOf: "2026-12-21",
		source: "Board",
		sourceUrl: "https://example.com/board",
		races: {
			2: [
				{ name: "Pat Challenged", status: "challenged", note: "petition challenged. Test." },
				{ name: "Off Person", status: "off", note: "removed from the ballot." },
			],
		},
	},
};
const show = (hash, decisions = []) => {
	location.hash = hash;
	ctx.input = { data, decisions };
	vm.runInContext(
		"S.data = input.data; S.decisions = new Map(input.decisions.map((d) => [d.race, d])); route();",
		ctx,
	);
	return els["#main"].innerHTML;
};
const count = (s, re) => (s.match(re) || []).length;

const plain = show("#/race/1");
assert.equal(count(plain, /Ballot status|class="bm/g), 0, "a race with no marks has no note");

const marked = show("#/race/2");
assert.match(marked, /Pat Challenged<a class="bm"[^>]*aria-label="petition challenged">\*<\/a>/);
assert.match(marked, /Off Person<a class="bm off"[^>]*aria-label="off the ballot">†<\/a>/);
assert.equal(count(marked, /class="bm/g), 2, "one mark per marked card, none on the others");
assert.equal(count(marked, /<h3 id="ballot-h">/g), 1);
assert.ok(
	marked.indexOf("ballot-h") > marked.indexOf('id="qs"'),
	"the note comes after the questions",
);
assert.match(marked, /\* Pat Challenged: petition challenged\. Test\./);
assert.match(marked, /As of Dec 21, 2026/);
for (const [, id] of marked.matchAll(/data-note="([^"]+)"/g))
	assert.ok(marked.includes(`<p id="${id}"`), "each mark has a line to jump to");
assert.match(
	marked,
	/value="Pat Challenged"> <span>Cllr\. Pat Challenged<span aria-label="petition challenged">\*</,
	"the choice carries the mark too",
);
assert.equal(count(marked, /type="checkbox" name="pick"/g), 3);

const decided = show("#/review", [
	{ race: "1", choice: "endorse", picks: ["Clear One"] },
	{ race: "2", choice: "endorse", picks: ["Pat Challenged"] },
]);
assert.equal(count(decided, /class="bm/g), 1);
assert.match(decided, /\* Pat Challenged: petition challenged/);
assert.doesNotMatch(decided, /Off Person/);
assert.doesNotMatch(
	show("#/review", [{ race: "1", choice: "endorse", picks: ["Clear One"] }]),
	/Ballot status/,
);

data.interviews = [];
ctx.input = { list: [["2", { race: "2", candidates: ["Off Person"], participants: "Pat <b>" }]] };
vm.runInContext("S.interviews = new Map(input.list);", ctx);
const interviews = show("#/interviews");
assert.match(interviews, /Off Person<a class="bm off"/);
assert.match(interviews, /Pat &lt;b&gt;/);

// In Spanish, the page's words, race names and dates change, and the answers don't.
data.wording = { es: { races: { 2: "Distrito 2" }, questions: { "Placeholder?": "¿Relleno?" } } };
location.href = "https://example.com/";
show("#/race/2");
vm.runInContext('setLanguage("es")', ctx);
const spanish = els["#main"].innerHTML;
assert.match(spanish, /<h2>Distrito 2<\/h2>/);
assert.match(spanish, /¿Relleno\?/);
assert.match(spanish, /Placeholder<\/p>/, "answers stay as written");
assert.match(spanish, /Voto del comité/);
assert.match(els["#title"].innerHTML, /Vecinos/);
assert.doesNotMatch(spanish, /Committee vote|Collapse all|undefined|\{\w+\}/);
vm.runInContext('setLanguage("en")', ctx);
assert.match(els["#main"].innerHTML, /Committee vote/, "and it switches back");
assert.doesNotMatch(els["#main"].innerHTML, /Distrito|¿Relleno/);

data.role = "member";
assert.doesNotMatch(show("#/interviews"), /taking part/, "members never see the interviews");
const member = show("#/race/2");
assert.doesNotMatch(
	member,
	/Committee vote|id="notes"|name="pick"/,
	"members never see the vote box",
);
assert.doesNotMatch(show("#/review"), /Final review/, "or the review page");
console.log("page.html: ballot status marks, note and member view OK");

// A template placeholder inside ordinary quotes would show up on the page as raw code.
const raw = code.match(/'[^'`\n]*\$\{(?:esc|cap|CFG)\b[^'`\n]*'/);
if (raw) throw new Error("Placeholder in a plain string: " + raw[0]);
