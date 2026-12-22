# Advanced

Most groups don't need this page.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.23, 24.22 or 26.12, or a later release of one of those.

```bash
npm install
npm run dev
```

It opens with an empty database, so you go through the same first-time setup. To start over, stop it and delete `.cloudflare/state`.

`npm run deploy` puts it online from your computer instead of using the button. `npm test` runs the tests, and `npm run check` checks types, lint and formatting.

## Sign in with each person's email

Cloudflare Access can email each person a code instead of using shared passwords. The free plan has a limit on the number of people, so check it first.

1. In the Cloudflare dashboard, go to **Workers & Pages**, select your Worker, then open the **Access** tab. Protect all of its traffic, and allow your committee's email addresses.
2. Name the editors. Everyone else you allow can read but not change things:

```bash
npx cf workers secrets update EDITORS --worker endorsement-committee --text "a@example.com,b@example.com"
```

While Access is on, the app ignores its own passwords, and members and the public can't get in. Before you turn Access off, make an editor password under **Who can see it** on the Setup page. Without one, nobody can sign in. If that happens, turn Access back on and make one.

## Optional sections

Add any of these files to `data/` and deploy. The files in `sample/` show the format. Use the race `id`s from the backup file.

| File                      | Section                                                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `data/finance.json`       | Campaign money                                                                                                               |
| `data/results.json`       | Past election results                                                                                                        |
| `data/ballot_status.json` | A `*` for a challenged petition, or a `†` for someone off the ballot. Run `npm run ballot -- backup.json` to check the names |

Only the committee sees these. `examples/chicago/` has scripts that build the first two for Chicago.

## Add or fix a language

Each file in `src/lang` is one language. To change a Spanish label, edit `src/lang/es.json`. To add a language, copy that file, name it with the language's two-letter code (`pl.json` for Polish) and translate the right-hand side of each line. Keep words in braces, such as `{name}`, as they are. `npm test` lists anything missing. The new language then appears on the Setup page.

Headings and notes that you write in `data/finance.json` and `data/results.json` stay in their original language until you add them to the `text` list in the language file, with your exact wording on the left.

## Get updates

Your copy doesn't update itself. To get a newer version, download a backup first, then merge the template's changes into your repository. Your answers and decisions are in the database, so changing the code doesn't touch them.

## How it's built

| File                                                | What it does                                                   |
| --------------------------------------------------- | -------------------------------------------------------------- |
| `src/index.ts`                                      | The Worker: every address, and who can use it                  |
| `src/auth.ts`                                       | Passwords, sign-in and roles                                   |
| `src/store.ts`                                      | The D1 database                                                |
| `src/importer.ts`                                   | Turns a CSV into questionnaires                                |
| `src/page.html`, `src/setup.html`, `src/login.html` | The pages                                                      |
| `config.json`                                       | Default settings, until someone changes them on the Setup page |

`answersOnly()` in `src/index.ts` lists every field that members and the public get. Anything new stays private until it's added there.
