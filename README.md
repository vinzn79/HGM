# Health Gate Monitor

A free, installable web app for tracking lab reports over the years: you upload a report (PDF, Word, Excel or photo) with its date and lab, the AI reads the values, you confirm them, and the app shows a dashboard for each test category with trends and suggestions.

## How it works

| Part | Where | What it holds |
|---|---|---|
| The app (this repo) | GitHub Pages | Code only — no personal data |
| Reports and values | Each user's own phone or laptop (IndexedDB) | All health data |
| Encrypted backup | A file the user downloads | AES-256 encrypted with the user's passphrase |
| Access list + usage count | Supabase (`allowed_emails`, `usage_log`) | Email addresses only |
| Report reading | Supabase Edge Function `extract-report` → Claude API | Passes the file through; stores nothing |

- **Sign-in:** Google. Only email addresses in `allowed_emails` can use the app. Admins manage the list in the app under **Settings → Family access**.
- **Cost control:** each person can have up to 25 reports read per day (`DAILY_LIMIT` secret).
- **Standardising across labs:** every value is converted to one standard unit (for example mmol/L → mg/dL) and compared with one standard adult range. Each lab's own printed range is also kept, and you can view charts as "% of that lab's range". A ▲ and a dashed line mark a change of lab or method between reports.

## Setup (one time)

### 1. Supabase
1. Create the project (done by Claude in the new organization).
2. **Add the Anthropic key:** Dashboard → Edge Functions → Secrets → add `ANTHROPIC_API_KEY` (from console.anthropic.com → API keys). Optional: `DAILY_LIMIT` (default 25) and `CLAUDE_MODEL` (default `claude-haiku-5-5`, with `claude-sonnet-5-5` as automatic fallback when nothing is found).
3. **Google sign-in:** Authentication → Sign In / Providers → Google → turn it on and paste the Client ID and Secret from step 2.
4. **Redirect URLs:** Authentication → URL Configuration → Site URL = your GitHub Pages address; add the same address under Redirect URLs.

### 2. Google Cloud (about 10 minutes)
1. Open console.cloud.google.com → create a project, for example "Health Gate Monitor".
2. APIs & Services → OAuth consent screen → External → app name, your email → publish the app ("In production"). The basic email and profile scopes don't need Google's review.
3. APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
   - Authorised JavaScript origins: your GitHub Pages address, for example `https://yourname.github.io`
   - Authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`
4. Copy the Client ID and Client Secret into Supabase (step 1.3).

### 3. GitHub Pages
Repo → Settings → Pages → Source: *Deploy from a branch* → `main` / root. The app will be live at `https://vinzn79.github.io/HGM/`.

### 4. Invite family
Open the app, sign in, go to **Settings → Family access**, add their Gmail addresses, and send them the link.

## Updating the app
After changing files, increase `VERSION` in `sw.js` (for example `ht-v2`) so installed apps pick up the new version.

## Files
- `js/catalog.js`: tests, categories, unit conversions, standard ranges, guidance text
- `js/normalize.js`: unit conversion and classification
- `js/analysis.js`: trends, category status, suggestions
- `js/charts.js`: charts with shaded normal and borderline zones
- `js/app.js`: screens
- `supabase/`: database rules and the AI function

This app is not a medical device and does not diagnose. Reference ranges are for adults; ranges for children and pregnancy differ.
