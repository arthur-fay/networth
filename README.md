# NetWorth+

A private, installable dashboard for a personal **NetWorth** Google Sheet: live interest that ticks every second, what-if payoff plans, deeper analytics, and quick entry that writes straight into the sheet. Works on a computer, an iPhone and an Android phone, and keeps working offline.

## How it stays private

```
 Your browser (GitHub Pages)  ──POST + secret key──▶  Your Apps Script web app  ──▶  Your NetWorth sheet
   code only, no data              (runs as you)          can only touch Monthly Spending A:D
```

- **The GitHub site holds only code.** No balances, no sheet ID, no keys. Anyone can load the page, but without your web app link, key and PIN it shows a locked screen.
- **The Apps Script link answers only requests that carry your secret key.** It can read your NetWorth tabs and add, edit or clear rows in *Monthly Spending* columns A–D (Date, Type, Amount, Account). It never touches formulas, other columns or other tabs.
- **Everything on your device is encrypted with your PIN** (PBKDF2 + AES-GCM): the link, the key, the cached data and entries waiting to sync. Other pages on the same github.io address can't read it.
- GitHub Pages can only restrict who opens a site on GitHub Enterprise Cloud, so on a personal account the protection is the key and PIN, not the page address.

## Setup

### 1. Create your private API (about 5 minutes)

1. Go to [script.google.com](https://script.google.com) and click **New project**. Name it `NetWorth+ API`.
2. Replace everything in `Code.gs` with the contents of [`apps-script/Code.gs`](apps-script/Code.gs).
3. At the top, replace `PASTE_YOUR_SHEET_ID_HERE` with your sheet's ID: the long part of its URL between `/d/` and `/edit`.
4. Choose **setup** in the function menu and click **Run**. Google asks you to allow access to your spreadsheets. Because this is your own unpublished script, it shows "Google hasn't verified this app": click **Advanced → Go to NetWorth+ API**. The **Execution log** then shows your **API key**.
5. Click **Deploy → New deployment**, choose **Web app**, then set **Execute as: Me** and **Who has access: Anyone**. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

"Anyone" lets your phone reach the link without signing in to Google; the key is what keeps others out. Don't share the URL or the key.

### 2. Publish the site on GitHub Pages

1. Create a repository (for example `networth`) and upload every file in this folder, keeping the folder structure.
2. Open **Settings → Pages**, set **Source: Deploy from a branch**, branch **main**, folder **/ (root)**, and save.
3. After a minute the site is live at `https://<your-username>.github.io/<repository>/`.

### 3. Connect

Open the site, paste the web app URL and API key, then choose a PIN (longer is stronger; letters are fine).

**On your phone:** open the site in Safari (iPhone) and tap **Share → Add to Home Screen**, or in Chrome (Android) tap **⋮ → Install app**. To skip retyping the link and key, go to **Settings → Set up another device** on a connected device and paste the setup code on the new one. Store the code in a password manager, never in a chat or note.

## What's inside

| Page | What it does |
| --- | --- |
| Home | Live net worth, assets and debt; interest and savings counters ticking every second; this month's cash flow; bills; things worth a look |
| Log | Every Monthly Spending entry with search and filters. Add entries with guided actions (pay a card, pay a loan, transfer, refund…) that write the exact rows the sheet expects, checked against the sheet's own row rules first. Edit or delete a row. Entries made offline wait on the device and sync later |
| Debts | Each balance with APR, due date, promo countdown, the monthly amount that clears a promo in time, live daily interest and payoff date at the plan amount |
| Plan | What-if simulator: monthly budget, strategy (promo-smart, highest rate, smallest balance or your own order), lump sum from savings, after-promo APRs. Shows the debt-free date, interest saved, promo outcomes, payoff order, and a net worth and cash projection. Includes a savings goal calculator |
| Insights | Net worth by day, money in and out by month, spending by type, account, day and weekday, biggest purchases, interest cost and savings growth, and data checks (sheet row errors, likely duplicates, unlogged bills) |

## Updating the API code

Edit `Code.gs`, then **Deploy → Manage deployments → ✎ Edit → Version: New version → Deploy**. The URL stays the same.

## If something goes wrong

- **"That URL didn't answer like NetWorth+"**: the deployment must be a *Web app* with access set to *Anyone*. After changing the code, deploy a new version.
- **"The API key was refused"**: copy the key again from the execution log, or run `rotateKey()` and enter the new key on each device.
- **A key or setup code leaked**: run `rotateKey()`. Old keys stop working at once.
- **A bad change reached the sheet**: use **File → Version history** in Google Sheets to restore.
- **Forgot the PIN**: on the lock screen choose **Forgot your PIN? → Reset this device**, then connect again. Your sheet isn't affected.

Live figures are estimates from the sheet's interest model; statements are the final word. The plan simulator is an estimate, not financial advice.
