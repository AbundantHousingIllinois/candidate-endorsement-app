# Endorsement committee app

A small private website for a group deciding which candidates to endorse. Committee members can:

- read every candidate's questionnaire side by side, one race at a time
- search the answers, and move between races with the arrow keys
- record a decision for each race (no endorsement, one candidate or two), with a vote count and notes
- check every decision on one Final review page

It can also show campaign money, past election results and ballot challenges.

It runs on Cloudflare Workers, with a D1 database for decisions and Cloudflare Access for sign-in. [Abundant Housing Illinois](https://abundanthousingillinois.org) built it for Chicago's 2027 City Council races.

## Try it

You need [Node.js](https://nodejs.org) 22.23, 24.22 or 26.12, or a later release of one of those.

1. Select **Use this template** on GitHub, and **make your copy private**. Then clone it.
2. Run:

```bash
npm install
npm run dev
```

It opens with made-up candidates. The Committee vote box is read-only until you name an editor: put `EDITORS=local-dev@example.com` in a file named `.dev.vars` and restart.

## Use your own races

1. **List the candidates.** Copy `sample/races.json` to `data/races.json` and edit it. An `id` can have lowercase letters, numbers and hyphens. Don't change an `id` after you start saving decisions.
2. **Edit `config.json`** (see below). Remove the sample entry in `lateExceptions`.
3. **Export the answers.** Download your form's responses as a CSV file. A Google Forms sheet works as is.
4. **Import them:**

```bash
npm run import -- ~/Downloads/responses.csv
```

This writes `data/questionnaires.json`, and the sample data disappears. Run it again whenever new answers come in, then deploy. If a candidate submits twice, the latest one counts.

The import stops and lists any name it can't match to `data/races.json`. It leaves out the columns in `excludeColumns`, plus any short column header that mentions email or phone. It also warns you if an answer contains an email address.

### Settings in `config.json`

| Setting                                       | What it does                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `title`, `subtitle`                           | The heading at the top of the page                                     |
| `race`                                        | What you call a race: ward, district, seat                             |
| `incumbentPrefix`, `incumbentTag`             | Text before an incumbent's name ("Ald. "), and the label on their card |
| `electionYear`                                | Used in the "Running in 2027" label on past results                    |
| `requireQuestionnaire`                        | `true` means only candidates who answered can be endorsed              |
| `editorsAre`                                  | Who can edit, in words, such as "co-chairs"                            |
| `signInHelp`                                  | Shown to someone who isn't signed in                                   |
| `colors`                                      | Your main color and accent color                                       |
| `timestampColumn`, `nameColumn`, `raceColumn` | The exact column headers in your CSV                                   |
| `excludeColumns`                              | Columns to leave out                                                   |
| `dateOrder`                                   | `MDY` or `DMY`, for dates such as 12/14/2026                           |
| `deadline`, `lateExceptions`                  | Marks late questionnaires. Use `null` for no deadline                  |
| `ignoreNames`                                 | Names on test submissions to skip                                      |

### Optional sections

Add any of these files to show its section. The files in `sample/` show the format.

| File                      | Section                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `data/finance.json`       | Campaign money                                                                                                |
| `data/results.json`       | Past election results                                                                                         |
| `data/ballot_status.json` | A `*` for a challenged petition, or a `†` for someone off the ballot. Run `npm run ballot` to check the names |

`examples/chicago/` has scripts that build the first two for Chicago.

## Put it online

You need a Cloudflare account.

1. Run `npm run deploy`. It creates the Worker and its database. The app refuses everyone until you finish the next step.
2. In the Cloudflare dashboard, go to **Workers & Pages**, select **endorsement-committee**, then open the **Access** tab. Select **Protect this Worker behind Access**, then **All traffic**. Add a policy that allows your members' email addresses.
3. Name the people who can record decisions. They must also be on the Access list:

```bash
npx cf workers secrets update EDITORS --worker endorsement-committee --text "a@example.com,b@example.com"
```

Everyone else on the Access list can read the app, but not change it.

## Keep it private

- **Don't commit answers or emails.** `.gitignore` leaves out `data/questionnaires.json` and CSV files. Because the answers aren't in git, deploy from a computer that has them; a deploy from GitHub would show the sample data.
- Keep your list of members out of the repo too.
- Every save records the person's email and the time. The `decision_log` table keeps every version, so you can recover an earlier one.
- If Access is ever turned off, the app refuses all requests instead of going public.

## Develop

`src/index.ts` is the Worker, `src/page.html` is the whole front end, and `src/data.ts` picks the data files. Run `npm test` for the tests and `npm run check` for types and lint.

[MIT license](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) to help out.
