// Checks how the setup page matches boundaries to races (src/setup.html, "matching").
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const page = readFileSync(new URL("../src/setup.html", import.meta.url), "utf8");
const part = page.split("// matching:start")[1].split("// matching:end")[0];
const { fits, fromFile } = vm.runInNewContext(`//${part}; ({ fits, fromFile })`);
const make = (kind, full, names) =>
	names.map((name) => ({ id: `${kind} ${name}`, kind, name, full: `${full} ${name}` }));
const senate = make("upper", "State Senate District", ["1", "2", "12", "3"]);
const house = make("lower", "State House District", ["1", "2", "12", "2A", "2B", "Belknap 01"]);
const go = (name, items, kinds) => Array.from(fits({ name }, items, kinds), (x) => x.id).join(", ");
const both = (name) => go(name, [...senate, ...house], ["upper", "lower"]);

assert.equal(both("Senate District 2"), "upper 2");
assert.equal(both("House District 2"), "lower 2");
assert.equal(both("2nd State Senate District"), "upper 2");
assert.equal(both("Assembly District 12"), "lower 12");
assert.equal(both("SD-02"), "upper 2");
assert.equal(both("House District 2A"), "lower 2A");
assert.equal(both("House Belknap 1"), "lower Belknap 01");
assert.equal(both("District 2"), "upper 2, lower 2", "without a chamber, it asks");
assert.equal(both("District 3"), "upper 3");
assert.equal(both("U.S. Senate"), "");
assert.equal(both("Congressional District 2"), "");
assert.equal(both("Mayor"), "");
assert.equal(go("Senate District 2", house, ["lower"]), "", "never the wrong chamber");
assert.equal(go("District 2", house, ["lower"]), "lower 2");

const cities = make("city", "City", ["York", "New York", "Springfield"]);
assert.equal(go("Mayor of New York", cities, ["city"]), "city New York");
assert.equal(go("Springfield Council District 2", cities, ["city"]), "", "not the whole city");

const square = { type: "Polygon", coordinates: [] };
const wards = fromFile(
	["1", "2", "2", null].map((ward) => ({ properties: { ward }, geometry: square })),
	"ward",
);
assert.equal(wards.length, 2);
assert.equal(wards[1].shapes.length, 2, "pieces of one district go together");
assert.equal(go("2nd Ward", wards, ["local"]), "local 2");
assert.equal(go("House District 2", [...wards, ...house], ["local", "lower"]), "lower 2");
console.log("setup.html: boundary matching OK");
