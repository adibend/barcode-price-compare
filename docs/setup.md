# Setup: accounts, AI, email

Nothing here goes into the code or into a chat. Each value is pasted straight into GitHub:
**repository → Settings → Secrets and variables → Actions → New repository secret**.
A feature stays off until its secrets exist, so they can be added one at a time. The CI job
"Which GitHub secrets are set" prints yes or no for each name, never the value.

## 1. Firebase (accounts, activity log, list sync)

Create a **new** Firebase project. Do not reuse `trip-flights`: this app closes its database to
direct access, and those rules would lock Trip Flights' users out. The release refuses that project.

1. [console.firebase.google.com](https://console.firebase.google.com) → Create a project, e.g. `sal-chacham`. Stay on the free Spark plan. Analytics isn't needed.
2. Build → **Authentication** → Get started → Sign-in method: enable **Email/Password**, **Google** and **Anonymous**.
3. Authentication → Settings → **Authorized domains** → Add `sal-chacham.adibend.workers.dev`.
4. Build → **Firestore Database** → Create database → Production mode → a location in Europe. (The release publishes the rules.)
5. Project settings → General → Your apps → **Web** (`</>`) → register. Copy the config as JSON, with quotes around the names, into the secret `FIREBASE_WEB_CONFIG`:
   `{"apiKey":"…","authDomain":"…","projectId":"…","appId":"…"}`
6. Project settings → Service accounts → **Generate new private key**. Paste the whole file into the secret `FIREBASE_SERVICE_ACCOUNT`, then delete the file.

If publishing the rules fails with "permission denied", give that service account the role
**Firebase Rules Admin** in Google Cloud → IAM.

## 2. Secrets

| Secret | For | Where from |
|---|---|---|
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Website and server | Cloudflare (Workers Scripts → Edit) |
| `FIREBASE_WEB_CONFIG`, `FIREBASE_SERVICE_ACCOUNT` | Accounts, log, lists | Step 1 |
| `ADMIN_EMAIL` | Who is the admin, and who gets sign-up and feedback emails | The admin's sign-in address |
| `GROQ_API_KEY` | AI assistant | [console.groq.com](https://console.groq.com) → API Keys |
| `RESEND_API_KEY` | Sign-up and feedback emails | [resend.com](https://resend.com) → API Keys. Without a domain it only delivers to the Resend account's own address, so that must be `ADMIN_EMAIL` |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Daily report, pipeline emails, emails to users | Google Account → Security → App passwords |
| `GEMINI_API_KEY` (optional) | Backup when Groq is busy | [aistudio.google.com](https://aistudio.google.com) |

**Cloudflare needs nothing by hand**: the release copies the server's secrets into the Worker.

## 3. Emails to users

They start as a rehearsal: every one goes to the admin, marked "[test · would be sent to …]". To go
live, add a repository **variable** (not a secret) `USER_MAIL_LIVE` with the value `1`.
