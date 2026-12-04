# ShelWeDuit

*Shall we duit? Track lah!*

A private spending tracker for bank screenshots and PDF statements. It runs entirely in Chrome on your phone. Your transactions, screenshots and statements are encrypted with your PIN and never leave the phone. This repository only holds the empty app.

## Put it online with GitHub Pages (one time)

1. On github.com, create a new repository, for example `ShelWeDuit`. Make it **Public** (free GitHub Pages needs a public repository; your data is never stored here).
2. Tap **uploading an existing file** (or **Add file → Upload files**), select **all the files in this folder**, and tap **Commit changes**.
3. Open the repository's **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, pick **main** and **/ (root)**, then **Save**.
4. After a minute or two the address appears at the top of that page, for example `https://YOUR-NAME.github.io/ShelWeDuit/`.

## Install on your phone

1. Open that address in Chrome on your phone (the personal side, not the work profile).
2. Choose a PIN of at least 6 digits.
3. Chrome menu (⋮) → **Add to home screen** / **Install app**.
4. While you're still online, open **Settings → Screenshot reader → Download**, so screenshots can be read offline later.

## Using it

- **Upload** screenshots from your banking app or online banking (phone or computer), or PDF statements. Screenshots that show a balance on each line, so they keep the balance bar exact, and the tracker checks every balance follows on from the one before it.
- Pick a batch of screenshots in any order. They're sorted by file name (screenshot time), and a screenshot that starts mid-day takes its date from the one before.
- **Other banks:** pick the bank on the Upload tab before choosing files (or add a new one there), so balances never mix. You can also manage accounts in Settings → Accounts, so balances never mix. Screenshots with dates like "30 Nov 2026", "30 Disember 2026" or 30/11/2026 and amounts in RM or MYR (with a minus sign, red/green colour, or DR/CR) are understood. PDF statements from other banks are read too (tested on sample Maybank, CIMB, Public Bank, Hong Leong, GXBank, AEON Bank and Ryt Bank layouts, plus RHB). Scanned statements can't be read yet.
- **Transfers between your own accounts:** a money out at one bank and a money in of the same amount at another, within a few days, are paired up automatically and both moved to the **Inter-bank transfers** category. They're left out of combined spending and money in, so your totals aren't doubled. When reviewing an upload, entries that match one already saved in another bank are set to Inter-bank transfers with that bank chosen; pick Inter-bank transfers on any entry to choose the bank yourself. For saved entries, open one and choose the other bank under "Transfer between my accounts?". If that bank's side isn't uploaded yet, a matching entry is added there so both balances move; it's swapped for the real one when you upload it.
- **Bank tags and focus:** with more than one bank, every transaction shows a coloured tag for its bank. Tap the balance at the top to see each bank's balance and switch the whole app between one bank and all banks.
- **Extras (version 2.1, switch each on or off in Settings → Features):**
  - **Budgets:** a limit per category for each month or pay cycle, with suggested amounts from your usual spending and a friendly nudge at 80% and when you go over.
  - **Bill reminders:** payments that repeat monthly or every 3 months are spotted, and Home shows the ones due in the next 10 days.
  - **Recap, missions and badges:** a recap pops up when a month or pay cycle ends, with missions set from your own spending, badges and a streak.
  - **Savings goals:** as many as you like, each linked to the account you save in.
  - **Export and tax helper:** Excel or CSV export with date, bank and category filters, and a tax relief summary using the list in `relief.json` (update it each year).
- **Updates:** a new version waits for "Update now" on the PIN screen, with a summary from `changes.json`. Bump `version.js` and `sw.js` together for each release.
- **Teach a layout:** if a bank's screenshots or statements aren't read right, open Settings → Accounts → Reading layouts (or tap Teach on a file when reviewing). Pick a sample, drag across where the Date, Description, Amount (or Money out and Money in) and Balance sit, set what to ignore at the top and bottom, and check the live preview before saving. Layouts are kept per bank and per type: bank app screenshots, online banking screenshots and PDF statements. The standard reading stays as the default.
- **Pay cycle view:** Home can show a calendar month or salary to salary. Salary is spotted from PAYROLL/SALARY/GAJI, or tick "This is my salary" on any transaction.
- **Balance alerts:** set a Warning limit (amber) and Critical limit (red) in Settings. The top bar and Home warn you whenever your balance drops below them.
- Check what was read, fix anything wrong, and untick repeats (they are unticked for you), then **Save**.
- **Back up** weekly from Settings. The backup zip is encrypted with your PIN. Keep it somewhere safe, such as Google Drive.
- If you forget your PIN, the data can't be recovered. Restore from a backup instead.

ShelWeDuit · Created by ShelGeek.

## Updating

Upload the new files over the old ones in the repository. The app picks up the update the next time it's opened with internet.
