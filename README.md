# An endorsement website any group can copy

If your group endorses candidates, you've probably done it with a spreadsheet, a pile of questionnaire answers, and a long night on a video call. Then the answers disappear, even though voters would like to read them, too.

This app puts the whole process on one website. Your committee reads the candidates' answers side by side and records its decisions. When you're ready, members and the public can read the same answers (but never your votes or notes).

![The committee's view of one race, with two candidates' answers side by side, a district map and the vote box](docs/images/race.png)

_These candidates are made up. The district boundary is real._

[Abundant Housing Illinois](https://abundanthousingillinois.org) built it for Chicago's 2027 City Council races, and we're sharing it because a school board race in another state has the same problem. It works for any office in the United States: city council, school board, state legislature, Congress and more.

## What your committee can do

- **Compare answers.** Every candidate in a race appears side by side, and you can search what they wrote.
- **See the district.** Each race can have a street map with its boundary.
- **Record a decision.** Save the endorsement, the vote count and private notes about why. You decide how many candidates you can endorse in a race.
- **Offer it in Spanish (machine-translated, not yet reviewed).** It's off until you turn it on. Have a fluent speaker check the wording first.
- **Plan interviews.** List who to talk to, and who from your group will be there.
- **Check everything at the end.** One page shows every decision, and every race that's still open.

![The Final review page, listing each race with its decision, endorsed candidates, vote count and notes](docs/images/review.png)

## How to start your own

You set it up in your browser. You don't need to write code or use a command line.

Follow the **[setup guide](docs/setup.md)**. You'll need:

- your candidates' answers, exported from Google Forms or another form tool
- a free [GitHub](https://github.com/signup) account, which holds your copy of the app
- a free [Cloudflare](https://dash.cloudflare.com/sign-up) account, which runs the website and stores your data

When you have those accounts, this button makes your copy:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/AbundantHousingIllinois/candidate-endorsement-app)

There are two steps after that: name your site, and add the answers. Maps, passwords and endorsement rules can wait.

![The Setup page, with two numbered steps for naming the site and adding answers](docs/images/setup.png)

Haven't sent a questionnaire yet? Read [Plan your questionnaire](docs/questionnaire.md) first. I contend that you should tell candidates, up front, that you'll publish their answers, and the guide has wording you can use.

## Who can see what

| Group     | Gets in with                 | Answers and maps | Votes and notes | Can change things |
| --------- | ---------------------------- | ---------------- | --------------- | ----------------- |
| Editors   | Editor password              | Yes              | Yes             | Yes               |
| Committee | Committee password           | Yes              | Yes             | No                |
| Members   | Member password              | Yes              | No              | No                |
| Public    | Nothing, once you turn it on | Yes              | No              | No                |

Members and the public don't see interviews or candidate photos, either.

The app makes the passwords: four random words, such as `maple-kettle-harbor-violin`. If one gets around, make a new one, and everyone who used the old one is signed out.

The tradeoff is that people share passwords, so the app can't prove who saved a decision (it records the name they typed when they signed in). If you need each person to sign in with their own email, use [Cloudflare Access](docs/advanced.md#sign-in-with-each-persons-email).

## Where your data goes

- **It stays in your own Cloudflare account.** It isn't in GitHub, and we can't see it.
- **The app doesn't log visits.** Cloudflare counts requests, but the app turns off the detailed logs, which include IP addresses (the number that identifies a visitor's internet connection).
- **Maps and fonts come from other services.** A visitor's browser gets streets from [OpenFreeMap](https://openfreemap.org), map code from jsDelivr and fonts from Google.

## What it doesn't do

- **Rank candidates.** For ranked-choice elections, put the order in the notes.
- **Connect a primary to its runoff.** List each one as its own race.
- **Collect each member's vote.** It records the committee's result.
- **Translate candidates' answers.** They appear in the language each candidate wrote them in.

## Help make it better

If your group uses this, tell us what confused you by [opening an issue](https://github.com/AbundantHousingIllinois/candidate-endorsement-app/issues). If you write code, start with [docs/advanced.md](docs/advanced.md) and [CONTRIBUTING.md](CONTRIBUTING.md). It's free to copy and change under the [MIT license](LICENSE).

Candidates take the time to tell us what they'd do in office. Let's make sure voters get to read it!
