# Job Application Copilot

Job Application Copilot is a local-first web app that helps a candidate move from scattered job links to a structured, semi-automated application workflow.

It stores a real profile, job preferences, multiple CV variants, reusable answers, saved searches, scoring decisions, automation settings, execution history, and review queues in one place. It is built for people who want the convenience of automation without losing visibility into what is being sent and why.

![Home overview](./public/readme/home-overview.png)

## What the app does

- Guides the user through onboarding instead of dumping every field on one giant screen.
- Stores profile data, preferences, CV variants, project evidence, and answer templates locally.
- Generates and reuses job searches so the user does not need to paste vacancies one by one.
- Imports jobs from supported sources and normalizes them into one review flow.
- Scores each job against the user profile and recommends whether to apply, review, or skip.
- Suggests the best CV variant for each vacancy.
- Runs real browser automation for supported portals when the workspace is ready.
- Keeps an application history with timestamps, statuses, notes, screenshots, and run logs.
- Works in Spanish or English depending on the browser locale.
- Adapts to light mode or dark mode using the system theme.

## Product workflow

### 1. Build your candidate base

The app starts by collecting the minimum information needed to apply safely:

- personal profile
- location and language level
- target roles and salary filters
- reusable answer templates
- one or more CV variants
- automation settings and portal credentials

The UI is intentionally split into phases so setup is easier to understand and less scroll-heavy.

### 2. Generate or save searches

The app can bootstrap searches from the user profile and target roles, then store them as reusable sources. That means the user can keep refreshing the pipeline without manually rebuilding the same search URLs every day.

### 3. Import vacancies

Supported search sources are imported into a single database. The importer extracts the key details needed for ranking and application decisions:

- title
- company
- work mode
- seniority
- job URL
- description
- source

### 4. Score and route each vacancy

Each job gets a recommendation based on fit, risks, and confidence. The output is practical rather than academic: the app decides whether the job is ready to apply, should be reviewed manually, or should be skipped.

### 5. Apply on supported portals

When the workspace is ready and real mode is enabled, the automation layer can open a supported portal, reuse stored profile data, answer common questions, upload the best CV variant, and submit when the portal truly confirms the application.

### 6. Keep a trustworthy history

Every run can leave a trace:

- submitted
- review ready
- failed
- latest message
- screenshots when available
- job-by-job notes

This makes it much easier to understand what happened after an automated run.

## Screenshots

### Home and guided onboarding

![Home overview](./public/readme/home-overview.png)

### Jobs flow in light mode

![Jobs flow light mode](./public/readme/jobs-light.png)

### Jobs flow in dark mode

![Jobs flow dark mode](./public/readme/jobs-dark.png)

### Mobile layout

![Mobile home](./public/readme/mobile-home.png)

## Key features

### Guided onboarding

The app does not assume the user already understands Prisma, Playwright, or job automation. The onboarding flow is designed to answer a simple question first: what do I need to fill in before this can help me?

### Multiple CV variants

The user can keep several CVs for different tracks such as:

- data / BI
- operations
- automation
- general analyst roles

The app can recommend which one to use for a specific vacancy.

### Saved answers

Repeated form questions can be answered from a reusable library instead of being rewritten over and over.

### Persistent local data

The app stores real workspace data locally, so the user does not need to re-enter everything every time they open the product.

### Workspace export

The workspace can be exported through the built-in export route, which makes local backup and migration easier.

### Real-mode safeguards

The app separates preview behavior from real submission behavior. Real applications should only happen when the user has explicitly configured the workspace for it.

### Better operational trust

Instead of pretending everything worked, the app distinguishes between:

- true submission confirmation
- review-ready blockers
- portal access problems
- real failures

## Portal support

Current portal coverage in this codebase focuses on:

- LinkedIn Easy Apply
- Get on Board

The architecture is agent-based, so each portal can have its own application logic under `agents/`.

Important note: the product is designed to be honest about portal limitations. If a portal triggers login walls, checkpoints, unsupported flows, or missing fields that cannot be answered safely, the app should stop and leave a useful review trail instead of inventing answers.

## Security and data handling

- LinkedIn passwords are stored locally and encrypted before persistence.
- The email remains editable in the UI, but the password is not re-rendered in plain text once stored.
- The app uses a local SQLite database by default.
- Local artifacts, logs, screenshots, and environment secrets are intended to stay out of version control.

## Tech stack

- Next.js 15
- React 19
- TypeScript
- Tailwind CSS
- Prisma
- SQLite
- Playwright
- Zod

## Project structure

```text
app/                  Next.js app router pages, server actions, API routes, and global styles
agents/               Portal-specific automation agents and shared browser helpers
components/           Reusable client-side UI components
lib/                  Database access, profile logic, automation runners, scoring, setup helpers
prisma/               Prisma schema
public/               Static assets
scripts/              Local setup, smoke tests, doctor checks, ingestion, and operation helpers
```

## Local setup

No Docker is required.

### 1. Install dependencies

```bash
npm install
```

### 2. Prepare the local workspace

```bash
npm run setup
```

What setup does:

- creates the local environment file when needed
- prepares the SQLite workspace
- makes the app ready to persist real data

### 3. Start the app

```bash
npm run local
```

This prepares the local workspace and starts the Next.js dev server.

If you only want the web server:

```bash
npm run dev
```

## Browser automation setup

To enable automated browser flows everywhere:

```bash
npm run playwright:install
```

The project can also use the user's default browser for visible runs when the automation flow supports it, which is useful for real-world portal sessions.

## Main commands

### Product checks

- `npm run typecheck`
- `npm run build`
- `npm run smoke:ui`
- `npm run qa:ui`
- `npm run doctor`

### Local workspace

- `npm run setup`
- `npm run local`
- `npm run reset-local`
- `npm run seed`

### Search and operation scripts

- `npm run ingest-once`
- `npm run run-saved-searches`
- `npm run run-once`
- `npm run operate-once`
- `npm run recover-stuck`

## How the automation behaves

At a high level, a real application run looks like this:

1. Load profile, preferences, CVs, and automation settings.
2. Select jobs that are ready to apply.
3. Launch a supported portal session.
4. Reuse stored profile data and answer templates.
5. Choose the best CV variant for the vacancy.
6. Attempt a real submission.
7. Mark the result as submitted, review ready, or failed.
8. Save traces, notes, and screenshots when relevant.

## UX decisions in this build

- The app favors phased flows over giant one-page forms.
- Manual vacancy entry exists, but it is secondary to automated search-based workflows.
- History and review states are visible without forcing the user to scroll through everything at once.
- Light and dark themes are system-aware.
- Locale switches between Spanish and English based on browser headers.

## Validation

These checks have been used in the local workspace during development:

```bash
npm run typecheck
npm run build
npm run smoke:ui
```

## What this is not

- It is not a cloud SaaS.
- It is not a mass-blast spam tool.
- It is not a guaranteed-success LinkedIn bypass.
- It does not claim a submission succeeded unless the portal confirms it.

## Roadmap direction

The most valuable next improvements are:

- broader portal coverage
- stronger handling of edge-case Easy Apply layouts
- even better recovery for review-ready cases
- richer CV tailoring per role family
- more polished analytics and reporting for long-running usage

## License

No license file is included yet. Add one before public redistribution if needed.
