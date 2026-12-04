# Budget Tracker — App Store Listing (DRAFT)

Ready for Mohamad's approval. Nothing here has been entered anywhere yet.
App Store Connect app still to be created (bundle ID `com.mohaboud.budgettracker`) when Mohamad gives the go.
Owner: Mohamad Abboud.

---

## 1. App name (max 30 characters)

**Budget Tracker** (14 characters)

## 2. Subtitle (max 30 characters)

**Bills, Paychecks & Debt** (23 characters)

## 3. Category

- **Primary:** Finance
- **Secondary:** Productivity (optional)

## 4. Primary language

English (U.S.)

## 5. Promotional text (max 170 characters — can be changed anytime without a new build)

Know what you pay every month — and what you owe — without anyone next to you seeing a single number. Every amount stays hidden until you tap to flip its card.

(159 characters)

## 6. Description

Budget Tracker is a simple, private way to keep track of your household money: bills, paychecks, spending, and credit cards — all in one place.

PRIVATE BY DESIGN
Money is personal. Every amount in Budget Tracker is hidden behind a card that shows only its title — "Total bill/credit", "Total income", "Total debt". Tap a card to flip it and see the number; tap again to hide it. Someone sitting next to you sees titles, never your money.

EVERY KIND OF INCOME
Not everyone gets a regular paycheck. Budget Tracker counts them all:
• Paycheck / Salary — weekly, every 2 weeks, or monthly
• Tips
• Commission
• Bonus / Reward
• Cash jobs and handyman / side jobs
• Freelance / gig work
• Business / self-employed income
• Rental income
• Pension / benefits
Your dashboard adds it all up into one total for other income (the breakdown by type lives on the Pay & Income tab).

BILLS THAT MATCH REAL LIFE
Add your recurring bills once — rent, electric, gas, water, internet, phone, car, insurance, subscriptions. A bill's payment can change from month to month (like an electric bill): set "this month's payment" once and it carries forward until you change it again. Mark bills paid, see what's unpaid, and see your autopay bills at a glance.

CREDIT CARDS, DONE RIGHT
A card's balance and its monthly payment are two different things, and Budget Tracker keeps them separate:
• "Monthly payments" counts only what you actually pay this month
• "Total debt" adds up everything you owe — and sits quietly at the bottom of the dashboard, not in your face

YOUR MONEY, BACKED UP — ONLY IF YOU WANT
Use the app right away with no account: everything stays on your device. When you want a backup, create a free account (the same sign-in as our Harmony app) and your budget syncs securely to your account, so it's there when you sign in on another phone. Sign out anytime — the app backs up your latest changes first, then removes the budget from that phone; sign back in and it all comes back.

MORE
• Jump to any month fast: tap the month at the top to pick a month and year
• Export a month's full report as a CSV file
• All dates shown the way you write them: MM-DD-YYYY
• Works on iPhone and iPad
• Free — no ads, no subscriptions, no in-app purchases

## 7. Keywords (max 100 characters)

budget,bills,paycheck,expenses,debt,credit card,monthly payments,money,savings,finance,household

(99 characters)

## 8. Price

Free. No in-app purchases, no subscriptions, no ads.

## 9. Age rating (expected)

**4+** — the app has no objectionable content of any kind; the rating questionnaire answers are "None" throughout. (Finance apps are not age-restricted by category.)

## 10. Privacy summary — READ BEFORE FILLING THE FORM

How the app actually handles data:

- **Used offline / signed out:** nothing leaves the device. All budget data is stored only in the app's local storage on the phone. No analytics, no tracking, no ads. (Signing out first backs up the latest changes to the account, then removes the budget from that device; signing back in restores it.)
- **Signed in (optional):** the account email address and the budget data the user entered are stored in the app's backend (Supabase — the same backend as Harmony) so the budget can sync and be restored on another device. Each account can only see its own data (row-level security). Nothing is sold, shared with third parties, or used for advertising or tracking.

**Recommended App Privacy labels (honest version):**

- Data Used to Track You: **None**
- Data Linked to You, used for **App Functionality** only:
  - Contact Info → Email Address (account sign-in)
  - User Content → Other User Content (the budget data the user types in, stored only when signed in)
  - Identifiers → User ID (the account's internal ID that ties the budget row to the account)
- Data Not Linked to You: none to declare

⚠️ **Flag for Mohamad:** Harmony and Rihanna Prayer were published with App Privacy set to "Data Not Collected". That is **not** accurate for Budget Tracker once someone creates an account, because the email and the synced budget do leave the device and are linked to the account. Declaring the three items above is the honest choice and matches how the app really works. (Apple's form also has a "Financial Info" data type; the budget numbers are best declared as User Content as above, since they are free-form data the user enters — Mohamad can confirm with the form in front of him when we submit.)

**Privacy policy page:** written 2026-11-24 — `~/workspace/budget-tracker/privacy/budget-privacy.html` (modelled on the Rihanna Prayer page; covers signed-out = nothing leaves the device, signed-in = email + budget data + user ID in Supabase, own-row only, no ads/analytics/tracking; deletion by email request to moh_aboud@hotmail.com). Still to do at submission time: publish it to a public URL (e.g. alongside Harmony's pages on abboudcode.github.io) and paste that URL into App Store Connect.

## 11. Review notes (draft, for the App Review Information section)

- The app works fully without an account; sign-in is optional and only enables cloud backup/sync of the user's own budget.
- Demo account: create one before submitting (like the Harmony reviewer demo account) so Apple can test sign-in and sync.
- All amounts are hidden by default by design (flip cards); this is a privacy feature, not missing content — tap any card to reveal its number.
