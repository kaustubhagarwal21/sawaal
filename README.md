# Sawaal

*Pehle sawaal, phir mulaqat.* (First the question, then the meeting.)

A dating app for eLitmus's candidates in which nobody is listed. It is a working prototype, built end to end for an eLitmus hiring assignment: nobody operates it as a service, and no real eLitmus record is read.

## What it is

- Women are never on display. There is no feed, no search and nothing to swipe, so nobody can browse anybody.
- She asks one question, from a short library of cards or in her own words.
- A few verified men answer it without knowing who asked. All they see is a stub: "A woman, 24-27, in Bengaluru."
- She reads the answers, words first, and introduces herself to at most 2 of their writers for each question. Only then can he see her.
- He pays Rs 149 only when he says yes to an introduction, and his first one is free. Asking, answering, reading and chat cost nothing.

**Why:** with an estimated four single men to every single woman in eLitmus's candidate base, a listing means a flood for her and silence for him, so there is no listing, and her attention is counted and shared out equally.

Roles follow each city's ratio, not gender: in a city where women outnumbered men, the men would ask and the women would answer and pay.

## Try it

**Live:** https://sawaal.vercel.app

Live or run locally, the app is one shared demonstration: an invented city, and one clock for everyone using it at the same time. It is laid out for a phone first.

Each demo account signs in with one tap on `/login`, and the front page has doors for Ananya, Rohit and the founder. To type one in instead, use its address and the shared password **`sawaal-demo`**. Every address is `<name>@demo.sawaal.example`, a reserved domain that can never receive mail.

| Account | Email | What it shows |
|---|---|---|
| Ananya | `ananya@demo.sawaal.example` | Asks. She has not posted a question yet, so nobody at all can see her. Start here. |
| Meera | `meera@demo.sawaal.example` | Asks. Her question has a full set of answers waiting to be read, and one conversation is already under way. |
| Rohit | `rohit@demo.sawaal.example` | Answers. He has one answer left this week and a Readout of how his earlier answers did. His first introduction will be free. |
| Imran | `imran@demo.sawaal.example` | Answers. Someone has introduced herself and is waiting for his yes. His first was free, so this one shows the test checkout. |
| Vikram | `vikram@demo.sawaal.example` | Answers, but not yet. The city has no place free for him, so he is waiting and can see where he stands. |
| The founder | `founder@demo.sawaal.example` | Runs it. What the pilot costs and earns, the reports waiting to be reviewed, and the consent log. |

Once you are signed in, a demo bar at the top says who you are and offers Switch persona, Let an evening pass and Reset the demo. To try joining as yourself, start at `/join`: the eLitmus check is simulated, and its "Give me a demo record" button makes a stand-in record for your email address.

### A five-minute route

The same route as the `/evaluate` page, where each step that needs a different person has a button that signs you in as them.

1. **Start on the front page.** Its first line, "Seen by 0 people", is what every new member is told first. Under the doors, the city's own numbers are published before anyone signs up.
2. **Ask, as Ananya.** Choose a question from the library, look at the stub, which is all that anyone answering will learn about her, and press Post my question.
3. **Let an evening pass**, in the demo bar at the top. The clock moves on 12 hours and up to 8 answers arrive. The mix is deliberate: two are generic and one of those is marked pasted in, one runs on too long, one is funny, and the rest name a person, a place or a moment.
4. **Introduce herself to one, then open Seen by.** Tag a few answers, open the profile of the writer you like best and press Introduce myself. Seen by now lists one person, why he can see her and since when.
5. **Withdraw.** On Seen by, press Withdraw the introduction. His view of her ends at once, and Seen by is back to 0.
6. **Answer, as Rohit.** Choose a question and answer it as he would, with something specific from his own life, then press Send my answer and let an evening pass. He is told that his answer was read, never whether it was kept or passed. If the person who asked introduces herself, a notice on his home screen leads to it and he has 72 hours to respond: say yes. His first introduction is free. Some of the invented askers only read, as in life; Imran has an introduction waiting either way.
7. **Open the Books, as the founder.** What the pilot costs and earns, the one number that would end it, the reports waiting for review and the consent log.

Reset the demo, in the demo bar, puts the five personas back as they started. The clock never moves back.

## What is real and what is simulated

**Real.** Every rule of the product runs as server code against a real Postgres database, with tests: who can see whom, who may answer which question, the weekly allowance and the queue for places, the fair draw, introductions and their clock, the fee, waivers and refunds, the consent record, data export and account deletion, blocking and reporting, and the hiding, in the cases the grievance page lists, of a profile reported for an intimate image or impersonation until someone reviews it.

**Simulated, and labelled wherever it appears:**

- **eLitmus verification.** A table of invented records stands in for eLitmus's candidate records, and the one-time code is shown on the screen instead of being emailed. The identity check for people outside the base is a stand-in as well.
- **Payments.** A test ledger records each Rs 149 charge, each waiver and each refund. There is no payment gateway, and no money moves.
- **Email.** Notices are written to an outbox inside the app (`/outbox`) and never sent.
- **The city.** Bengaluru, filled with invented members, each labelled "Demo persona": 60 askers and 258 answerers (240 with a place, 18 waiting for one), about four answerers to each asker on purpose. It comes with 28 days of generated history, so every figure on the Board is counted from rows. The named personas follow scripts.
- **The clock.** Demo time is the real time plus a stored offset. Let an evening pass moves it on 12 hours, and it never moves back. After 45 minutes in which nobody signed in has used the demo, the next person to sign in finds the five personas as they started.
- **Pictures and the operator.** Pictures are drawn monograms. The operator, its address and the Grievance Officer are placeholders in square brackets.

## The rules in numbers

Nearly every number behind the product's rules lives in `src/config/rules.ts`, most with a comment on why it was chosen. Screens and messages read these constants, so the rules a member is shown are the rules the server enforces. The values below were read from that file. The demo personas' pace and the 45-minute restore live in `src/demo/engine.ts`.

| Rule | Value | Constant |
|---|---|---|
| Answers a question takes before it closes | 8 | `ANSWERS_PER_QUESTION` |
| Days a question stays open if it does not fill | 7 | `QUESTION_OPEN_DAYS` |
| Length of a question in her own words | 20 to 200 characters | `QUESTION_MIN_CHARS`, `QUESTION_MAX_CHARS` |
| Length of an answer | 40 to 400 characters | `ANSWER_MIN_CHARS`, `ANSWER_MAX_CHARS` |
| For its first hours a question is offered only to the eligible answerers read least in the last 28 days | 16 people, for 24 hours | `FAIR_DRAW_SIZE`, `FAIR_DRAW_HOURS`, `FAIR_DRAW_LOOKBACK_DAYS` |
| Answers each admitted answerer may write in a rolling 7 days, the same for everyone in a city | 1 to 3 (2 while a city has no history) | `ALLOWANCE_MIN`, `ALLOWANCE_MAX`, `ALLOWANCE_DEFAULT`, `WEEK_DAYS` |
| An answer she has not decided on goes back to its writer after | 7 days | `UNREAD_RETURN_DAYS` |
| How long after her decision she can still open his profile, keep or pass alike, and introduce herself to a kept answer | 14 days | `KEEP_DAYS` |
| One follow-up on a kept answer: its length, and his time to reply | 140 characters; 72 hours | `FOLLOWUP_MAX_CHARS`, `FOLLOWUP_REPLY_HOURS` |
| Introductions from one question, at most | 2 | `MAX_INTRODUCTIONS_PER_QUESTION` |
| His time to say yes or step back once she introduces herself (she is never timed) | 72 hours | `RESPONSE_WINDOW_HOURS` |
| No new answers after he lets an introduction lapse, for | 7 days | `NO_RESPONSE_LOCKOUT_DAYS` |
| The one charge, paid when he says yes to an introduction | Rs 149; his first is free; 1 waiver in any 365 days | `INTRODUCTION_FEE_INR`, `FIRST_INTRODUCTION_FREE`, `WAIVERS_PER_YEAR`, `WAIVER_YEAR_DAYS` |
| The fee is refunded if she writes nothing after his yes (at once if she ends the introduction without writing), or if she ends it in any way soon after his yes. It is also refunded if she deletes her account or is removed while they are talking, or if his report about her is upheld or is still waiting for review when she deletes her account | after 7 days; within 24 hours | `REFUND_IF_SILENT_DAYS`, `REFUND_IF_WITHDRAWN_HOURS` |
| When one side of a city outnumbers the other by this much, the scarcer side asks and the other answers | 1.5 to 1 | `ROLE_RATIO_THRESHOLD` |
| In a city whose pool is smaller than this, no side counts as scarce, so everyone may both ask and answer | 10 people | `SMALLEST_POOL_WITH_SIDES` |
| A city opens at this many verified askers, and closes if it has not reached them by this day of a pilot | 60; day 45 | `CITY_OPENS_AT_ASKERS`, `CITY_STOP_DAY` |
| Youngest member; width of the age band an answerer sees | 18; 4 years | `MIN_AGE`, `AGE_BAND_YEARS` |
| Different readers who must tag his answers before any tag reaches his Readout | 5 | `TAG_SUPPRESSION_MIN` |
| Longest chat message; messages before the card on meeting safely appears | 1,000 characters; 6 | `MESSAGE_MAX_CHARS`, `SAFETY_CARD_AFTER_MESSAGES` |
| Legal clocks in the moderation queue: an intimate-image or impersonation report; any grievance | 2 hours; 7 days | `TAKEDOWN_HOURS`, `GRIEVANCE_DAYS` |
| Let an evening pass moves the demo clock on by | 12 hours | `DEMO_STEP_HOURS` |

## How it is built

**Stack.** Next.js 16 (App Router, Server Actions, Cache Components), React 19 and TypeScript in strict mode; Tailwind CSS 4; Drizzle ORM over Postgres; PGlite, a Postgres compiled to WebAssembly that runs inside Node, for local development and tests; `pg` for hosted Postgres; drizzle-kit for migrations; zod for form input; bcryptjs for password hashes; Vitest and Playwright for tests; the Castoro and Anek Latin fonts through `next/font`. The project was started from `create-next-app`. It can be added to a phone's home screen (a web app manifest, and a service worker that only shows an offline page). It is hosted on Vercel, with Postgres on Neon, both in Singapore.

**Where the rules live.**

- `src/config/rules.ts` holds the numbers behind the rules (see the table above), and `src/config/options.ts` every fixed list.
- `src/lib/` holds the pure rules, with no database: roles from a city's ratio, eligibility, the fair draw, the allowance, the odds in the Readout, text checks and the stub.
- `src/server/` holds the rules that touch data. Each function takes the database, the acting member's id where there is one, and the time as arguments, checks again who may do what to which row, and returns a small plain object shaped for its screen. An expected failure is a return value with a message for the member. Limits that must hold when two requests arrive together (8 answers, 2 introductions) lock the question's row inside a transaction.
- `src/app/` holds the screens, in three route groups: `(site)` for public pages, `(app)` for members and `(founder)` for the founder. Pages call server functions; none decides a rule itself.
- `src/db/schema.ts` is the data model. It has no column for a test score, caste, religion or salary, so none of them can be shown or filtered on.
- `src/content/` holds the decisions page, the Books' targets, the question cards and the policy pages, as data.

**Seen by: one rule, in one place.** `profileAccess` in `src/server/visibility.ts` is the only way to load a person. Profile pages, photos and conversation headers all ask it first, and it answers none, intro (she has introduced herself and he has not yet said yes: first name, age, photo, city and her three lines), full or self. The Seen-by list, `whoCanSeeMe`, is its mirror: it gathers every answer you wrote and every introduction you made, and keeps a line that names its person only if `profileAccess` says that person can see you now. Both use the same `answerOpensProfile`, so the list never leaves out someone who can see you. Keep and pass end her view at the same moment, 14 days after her decision, so an honest list does not tell him which she chose. An asker who has not introduced herself appears to him only as "the person who asked" her question, never by name. Her line lasts until the end his answer gives it, even after she can no longer see him (paused, hidden or blocked), because a line that went at that moment could tell him who she is. His report, and "Stop showing my profile", which takes his answer back, act on his answer and are resolved on the server, so her id never reaches his browser.

**The demo city and its engine** (`src/demo/`).

- `world.ts` simulates the background city: a pure function, repeatable from a seed, that plays the city forward in 12-hour steps and never rewrites an earlier step. `seed.ts` writes the first 28 days in one transaction on first use, and its `rollCity` writes only what each new step adds as demo time passes.
- `personas.ts` holds the people written by hand: the 5 members you can sign in as, 12 named answerers and 8 named askers, each with a voice kept consistent across their profile, answers (`answer-bank.ts`) and messages (`chat-lines.ts`). `generate-city.ts` invents the other 293. The founder's account is made in `seed.ts`.
- `engine.ts` makes the named personas respond to a real member: answers to her question at staggered times, from 1 minute to 9 hours after she posts; a yes and replies when she introduces herself; a read of his answer, after which a named asker introduces herself or passes according to her script and to what he wrote. Every act goes through the product's own server functions, except that a named answerer's answer is inserted directly so that his weekly allowance does not run out; it still respects her filters, blocks and avoid list. Then the engine runs the product's own settling jobs: lapsed introductions, refunds, answers not read in time, places and roles.
- `ensureDemo` runs on sign-in, on every signed-in page, on the Board and on Let an evening pass. It seeds an empty database, runs the engine at most once a minute of demo time (an atomic claim on an `app_meta` row stops two requests running it together), and restores the five personas through `evaluators.ts` when that is due.

**Tests.** More than 1,500 unit and integration tests (Vitest). The rules that touch data are tested against a real Postgres: each test gets a fresh in-memory PGlite database, copied from a migrated template (`test/test-db.ts`), and builds its situation with factories (`test/factories.ts`). The tests sit beside the code they test, and in `test/` for screen logic and the demo. 20 browser tests in 12 files (Playwright): 18 run on a 390 by 844 phone screen, walking through the demo as each persona and as a new visitor, opening the public pages and checking that the app is up, and 2 check on a desktop screen that the app is up. They build the app and start the production server on an empty embedded database, so the first door opened has to seed the city, as on a fresh deployment.

## Run it locally

Use Node.js 20.19 or later on Node 20, 22.13 or later on Node 22, or Node 24 or later (the versions every installed package accepts), and npm. Nothing else is needed: without `DATABASE_URL` the app uses PGlite, keeps its data in `.data/pglite` and brings the schema up to date on first use.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The first time, opening the front page or signing in seeds the demo city. To seed it ahead of time instead, run this while the server is stopped (the embedded database serves one process at a time); a second run changes nothing:

```bash
npm run db:seed
```

To start again from nothing, stop the server and delete `.data/pglite`.

Tests and checks:

```bash
npm test            # unit and integration tests, a few minutes
npm run test:e2e    # browser tests: builds the app, serves it on port 3211 with an empty database, drives Chrome
npm run typecheck   # TypeScript
npm run lint        # ESLint
```

The browser tests drive the Google Chrome installed on the machine. To use Playwright's own browser instead, run `npx playwright install chromium` once and set `E2E_CHANNEL=chromium`.

No environment variable is needed to run locally. These are the ones the code reads, with safe example values:

| Variable | Example | What it does |
|---|---|---|
| `DATABASE_URL` | `postgres://sawaal:sawaal@localhost:5432/sawaal` | Points the app at this Postgres server instead of the embedded database (see below). |
| `PGLITE_DIR` | `.data/pglite` | Where the embedded database keeps its files (this is the default). |
| `DEMO_MODE` | `off` | Turns the demonstration off: no invented city, no one-click sign-in, no demo clock. Unset, or any other value, leaves it on. |
| `AVOID_LIST_PEPPER` | `a-long-random-string` | A secret mixed into the stored hashes of avoid-list addresses, employers and colleges. Set it once on any real deployment and keep it, since a new value no longer matches the hashes already stored; without it a fixed development value is used. |
| `E2E_CHANNEL` | `chromium` | The browser the browser tests drive (the installed Chrome by default). |
| `E2E_PORT` | `3211` | The port of the server the browser tests start. |
| `E2E_BASE_URL` | `http://localhost:3000` | Runs the browser tests against a server that is already running instead of building one. |

With `DATABASE_URL` set, apply the schema first with `npm run db:migrate`, then seed with `npm run db:seed` if you like. Set the variable in the shell for these two commands: the seed script does not read `.env` files.

## Decisions, and what would prove them wrong

Every decision is set out on the `/why` page, whose text lives in `src/content/decisions.ts`: why it was made and what was turned down, and, where they exist, the evidence with how far to trust it and the measurement that would prove it wrong. The page also says the mechanic is not new (Siren, The Catch and Pickable came first) and what differs here. Its kill lines, which the founder's Books track:

- **Nobody is listed.** The share of verified askers who post a question within 7 days of joining. Under 20%, being unlisted is not reason enough to ask.
- **She asks, he answers unseen.** The share of completed questions that lead to at least one introduction. Under 25%, the format is producing reading without choosing.
- **Eight answers, and no clock on her.** The share of questions that reach 8 answers within 7 days. Under half, the number or the allowance is wrong.
- **She is revealed in stages.** The share of introductions answered yes. Under 60%, her reveal is turning into rejections, and I move to authorising the fee when he writes his answer.
- **One follow-up, and pasted text is labelled, not blocked.** The share of tagged answers marked "generic". Over half, the answers are not worth her time and the format needs a different step.
- **A city opens at 60 askers, with a stop date.** Fewer than 60 verified askers by day 45: close the city and tell everyone who signed up.
- **The honest size of the money.** Fewer than 90 askers asking each week by day 90 of the pilot: stop, and do not open a second city. On the Books' own assumptions the 90-day pilot costs about Rs 5.9 lakh, and its fees come to Rs 9,655.

## Known limitations

- Signing up tells you when an email address already has an account. Closing that needs email verification, which this prototype does not have.
- No email is ever sent, so there is no email verification and no way to reset or change a password.
- Nothing limits repeated attempts to sign in or sign up.
- The timed jobs (the refund after 7 days of silence among them) are run by the demo engine as people use the app. A real service would run them on a schedule: with `DEMO_MODE=off` nothing does.
- Identity checks, the eLitmus records, payments and email are simulated, and being single is a signed declaration that nothing checks.
- There is one city, Bengaluru, and everyone in it is invented. The Board counts real rows, but the rows were generated, so its figures are not evidence that the product works.
- Pictures are drawn monograms; a member cannot upload a photo.
- The demo is shared. Anyone using it at the same time moves the same clock, and a reset, or the restore after a quiet spell, puts the five personas back even if someone else is part way through as one of them.
- The reset, and the restore after a quiet spell, put the personas' privacy choices, languages and what they are looking for back, and empty their avoid lists, without the dated records every other change writes. A question open across a reset can therefore be judged by the choices the reset put back, not by those the persona had when the question reached them.
- A conversation asks the server for new messages every 4 seconds while it is open on screen; nothing is pushed.
- On the hosted site a signed-in page is sent as a prebuilt outline with no member's data in it, from the host's cache, and the member's own part is streamed after it in the same response. That response carries `Cache-Control: public, max-age=0, must-revalidate`, not `no-store`: no cache may reuse it without asking the server again, but nothing tells a browser on a shared computer to forget the page once the member signs out. For the same reason a signed-out request for a signed-in address answers 200 with the empty outline and is sent to `/login` from inside the page. The export, the photos and a conversation's messages do send `private, no-store`.
- "Stop showing my profile", on the Seen-by line of an asker who has not introduced herself, takes his answer back. It is not a block of the person, because he has not been told who she is, so a question she asks later can still reach him.
- The Seen-by line of an asker who has not introduced herself can outlast her view of his profile (if she pauses, is hidden or a block comes between them), so the list can show someone who can no longer see him, though never leave out someone who can.
- Nothing records which question a profile was opened for, so a named Seen-by line gives only the day that person last opened the profile. The date still changes at the first opening of each day: an answerer who watches it, and is told around then that an answer of his was read, could guess that the person he knows by name asked that question. Recording what each opening was for needs a new column.
- When an asker pauses, is hidden for review or is suspended, or a block comes between her and someone who answers, her open questions leave his list of questions at that moment. When she deletes her account, her questions are erased, and his answers to them go too. Someone who knows her by name, and sees a question or an answer disappear at the same moment as their conversation changes, can guess that the question was hers. Except after a deletion, closing that would mean judging an open question by the asker's standing when it was posted, which this build does not do.
- Tags reach a man's Readout only in blocks read by 5 different askers, so a block fills later when two of his answers were read by the same asker. When his tags first appear can therefore tell him whether two questions he answered had the same asker. Counting a block by answers to different questions would depend on nothing hidden, but would no longer promise 5 different readers.
- A member who deletes his account while a report he made about an asker is still waiting gives up the refund that report could have returned: the introduction is erased with his account, and nothing kept afterwards ties the order to it. The terms say so; the delete confirmation on the Account page does not.
- The demo engine and the seed carry their own copies of the rule for who may answer a question, and they judge both people by their profiles as they are at that moment. The server judges an open question by the profile and choices in force when it was posted, so a persona who edits her profile after posting can receive simulated answers the server's rule would not have allowed.
- Left out of this build: a line from someone who knows the member, voice answers, and the family-readable page the Books describe.
- The interface is in English only. The browser tests run in Chrome only; they walk the demo at one phone size, and on a desktop they only check that the app is up.
