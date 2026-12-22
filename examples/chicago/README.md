# Chicago example

Scripts Abundant Housing Illinois uses to fill the optional sections for Chicago's alderperson races. They need [uv](https://docs.astral.sh/uv/) or Python 3.11 or later, and no other packages.

Set each race's `id` in `data/races.json` to its ward number (`"1"` to `"50"`), then run these from the top folder:

| Script                                            | Writes              | Source                                                                              |
| ------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------- |
| `uv run examples/chicago/build_finance.py`        | `data/finance.json` | Illinois State Board of Elections bulk files. Downloads about 250 MB into `.cache/` |
| `uv run examples/chicago/build_elections_2023.py` | `data/results.json` | The results tables in Wikipedia's "2023 Chicago aldermanic election"                |

`build_finance.py` matches candidates to committees by name and prints every match. Read the list, and put corrections in `data/finance_overrides.json`.

For the wording, use these settings in `config.json`:

```json
"race": { "one": "ward", "many": "wards" },
"incumbentPrefix": "Ald. ",
"incumbentTag": "Ald."
```

For another city or state, use the scripts as a starting point, or write the two files by hand. `sample/finance.json` and `sample/results.json` show the format.
