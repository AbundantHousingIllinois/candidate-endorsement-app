# Setup guide

You can stop after any step and come back later.

## 1. Make your copy

1. Create free accounts at [GitHub](https://github.com/signup) and [Cloudflare](https://dash.cloudflare.com/sign-up). Use an email address your group controls, not one person's, so you can hand the site over later.
2. Select this button:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/AbundantHousingIllinois/candidate-endorsement-app)

3. Connect your GitHub account when Cloudflare asks. Keep the suggested settings, and choose a **private** repository if you're offered the choice.
4. Wait for it to finish, then open your new site. Its address ends in `workers.dev`.

**Open it right away.** The first person to visit becomes the site's editor. If someone gets there before you, delete the Worker and its database in Cloudflare, and start again.

## 2. Save your editor password

Enter your name and select **Create my editor password**. Save the password in a password manager. The site shows it only once.

The site now shows made-up candidates, so you can look around. Your own will replace them.

## 3. Name your site

On the Setup page, enter your group's name and what you call a race: district, ward or seat. For your colors, pick one or type its hex code, such as `#4B2E6B`. Choose a dark main color, because the text on it is white.

## 4. Add the candidates' answers

### Get a CSV file from your form

| Form tool                    | What to do                                                                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Google Forms                 | Open the form's **Responses** tab and select **View in Sheets**. In the spreadsheet, select **File > Download > Comma-separated values (.csv)** |
| Microsoft Forms              | Open the results in Excel, then save a copy as **CSV UTF-8**                                                                                    |
| Airtable                     | Open the grid view and choose **Download CSV** from the view's menu                                                                             |
| Typeform, Jotform and others | Look for **Export** or **Download** on the results page, and choose CSV                                                                         |
| SurveyMonkey                 | Export all individual responses as CSV. If there's a second row of headings under the first, delete it                                          |
| Paper, email or PDF          | Make a spreadsheet with one row for each candidate and one column for each question. Add columns for the name and the race                      |

The first row must be the questions, and each row after it one candidate's answers.

### Choose the file

1. **Which column is which?** The app guesses the candidate's name, their race and the time they answered. Fix any it got wrong. Clear the box beside any question you want to keep private. Columns that look like emails, phone numbers or addresses start out cleared, and the page lists every question with the word "address" in it so you can check them.
2. **Everyone who's running.** The list starts with the people who answered. Add everyone who didn't, one per line:

   ```
   District 1, Clover Meadowlark, incumbent
   District 1, Hazel Thicketson
   District 2, Ash Birchgrove
   ```

   You can also paste three columns from a spreadsheet. Your elections office publishes the official list.

3. **Who are these?** If a name on a form doesn't match your list, choose who it is, or skip it if it was a test. The app remembers for next time.
4. **Check the warnings.** The app tells you about answers that seem to include an email address or phone number, and about candidates who answered twice. It shows only their latest answers.
5. Select **Save and show on the site**.

### Add newer answers later

Export the whole spreadsheet again and repeat these steps. Your decisions, column choices and name matches stay as they were.

### If something goes wrong

| Message                                                                   | What to do                                                                     |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Two columns are named the same                                            | Rename one in the spreadsheet, then export it again                            |
| Can't read the date                                                       | Change **Dates look like**, or choose **Not in this file** for the time column |
| The CSV ends inside a quoted answer                                       | The download was cut off. Export it again                                      |
| These saved decisions are for a race or candidate that's no longer listed | Put the candidate back on the list, spelled the same way                       |
| That's too much data to save                                              | Leave out some columns. The limit is about 1.9 MB of text                      |

### Add photos

Photos are optional, and only the committee sees them. On a race's page, select **Add photo** under a candidate. The app crops the picture to a small square. Use pictures you're allowed to use, and check that each one shows the right person.

## Whenever you like

Your site works now. Everything from here on is optional, in any order.

### Set your endorsement rules

Under **Endorsement rules** on the Setup page, choose the most candidates you can endorse in one race. If some races are different, such as an at-large council election with three seats, select **Add a different limit**. You can also allow endorsements of candidates who didn't answer the questionnaire.

### Add maps

Tick what your races are for. You can tick more than one, such as both chambers of a state legislature.

| Your races                                                                                               | Where the boundaries come from                                                          |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| U.S. House, state senate, state house or assembly, counties, cities, townships, unified school districts | The U.S. Census Bureau. Choose your state                                               |
| City council wards or districts, county board districts, other local districts                           | A GeoJSON file you upload. Many cities and counties have one on their open data website |
| Statewide races and at-large seats                                                                       | Skip the map                                                                            |

If you cover both chambers, put the chamber in each race's name, such as **Senate District 2** and **House District 2**. If your form asks for the chamber and the district number separately, choose both columns when you import the answers, and the app joins them.

The app shows every boundary it found on one map. **Check that it's the right place,** and compare at least one with an official map, because districts change. If it can't tell which boundary fits a race, it asks you.

Saving maps replaces the ones you had, so use one source for all of them.

### Choose who can see it

Turn on a password for your **committee**, and one for your **members** if you want them to read the answers. Send each group only its own password.

Before you share it more widely, select **Public view** at the top of the site. It shows exactly what members and the public get.

When you're ready, turn on **Anyone can read the candidates' answers**. You can turn it off again, but search engines and visitors may keep copies.

### Offer the site in Spanish

Under **Languages** on the Setup page, turn on Spanish. Readers get a button to switch languages, and people whose browser is set to Spanish see Spanish first.

- **Buttons and labels** are already translated, by machine. Ask a fluent speaker to check them.
- **Titles, race names and questions** are yours to write. The app fills in common names, such as "Distrito 2" for "2nd Ward", until you write your own. A question without a translation stays in its original language.
- **Candidates' answers aren't translated,** so nobody is misquoted. A note tells readers so.

To send someone straight to the Spanish version, add `?lang=es` to the address, such as `https://your-site.workers.dev/?lang=es`.

### Plan interviews

On the **Interviews** page, add each candidate you want to talk to, then type who from your group will take part. The page shows the committee's notes beside each name, so you can print it as a checklist.

### Back up and hand over

- **Back up after every meeting.** On Final review, select **Download spreadsheet** for the decisions, or **Download full backup** for everything. Both include private notes.
- **Restore a backup** at the bottom of the Setup page. It replaces everything except the passwords, so it also works for moving to a new site.
- **Handing it over:** give the new leaders the GitHub and Cloudflare accounts, then make new passwords.
- **After the election:** download a last backup, then use **Delete everything** if you no longer need the site. The editors' password stays, so nobody else can take over the address. To take the site offline as well, delete its Worker in the Cloudflare dashboard.

## What it costs

A site like this should fit within Cloudflare's and GitHub's free plans. Check [Cloudflare's current limits](https://developers.cloudflare.com/workers/platform/pricing/) if you expect heavy traffic.
