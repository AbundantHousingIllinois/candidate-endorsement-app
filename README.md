# Endorsement committee app

A website for a group deciding which candidates to endorse. It works for any office in the United States: city council, school board, state legislature, Congress and more.

**The committee** can:

- read every candidate's questionnaire side by side, one race at a time, and search the answers
- see a street map of each district
- record a decision for each race, with a vote count and private notes
- check every decision on one Final review page
- list who to interview, and who from your group will take part

**Members and the public** can read the candidates' answers at the same address, when you choose to let them. They never see votes, notes, interviews or photos.

You set it up in your browser. You don't need to write code or use a command line.

[Abundant Housing Illinois](https://abundanthousingillinois.org) built it for Chicago's 2027 City Council races.

## Get started

Follow the **[setup guide](docs/setup.md)**. You'll need:

- your candidates' answers, from Google Forms or another form tool
- a free [GitHub](https://github.com/signup) account and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account

Haven't sent a questionnaire yet? Read [Plan your questionnaire](docs/questionnaire.md) first. It has wording that tells candidates you'll publish their answers.

## Who can see what

| Group     | Gets in with                 | Answers and maps | Votes and notes | Can change things |
| --------- | ---------------------------- | ---------------- | --------------- | ----------------- |
| Editors   | Editor password              | Yes              | Yes             | Yes               |
| Committee | Committee password           | Yes              | Yes             | No                |
| Members   | Member password              | Yes              | No              | No                |
| Public    | Nothing, once you turn it on | Yes              | No              | No                |

The app makes the passwords: four random words, such as `maple-kettle-harbor-violin`. A new password signs out everyone who used the old one.

Passwords are shared, so the app can't prove who saved a decision. It records the name people type when they sign in. If you need each person to sign in with their own email, use [Cloudflare Access](docs/advanced.md#sign-in-with-each-persons-email).

## Good to know

- **Check the law first.** In the United States, 501(c)(3) nonprofits can't endorse candidates. Other groups may have to follow campaign finance rules. Ask a lawyer who knows your state.
- **Your notes could become public.** Someone could share them, or a court could ask for them. Write them with that in mind.
- **Your data stays in your own Cloudflare account.** It isn't in GitHub, and the makers of this app can't see it.
- **Visits aren't logged.** Cloudflare counts requests, but the app turns off its detailed logs, which include IP addresses.
- **Maps load from other services.** A visitor's browser gets streets from [OpenFreeMap](https://openfreemap.org), code from jsDelivr and fonts from Google.

## What it doesn't do

- Rank candidates. For ranked-choice elections, put the order in the notes.
- Track primaries and runoffs separately. List each one as its own race.
- Collect votes from each committee member. It records the result.
- Show the app's own buttons and labels in languages other than English.

## For developers

See [docs/advanced.md](docs/advanced.md) and [CONTRIBUTING.md](CONTRIBUTING.md). [MIT license](LICENSE).
