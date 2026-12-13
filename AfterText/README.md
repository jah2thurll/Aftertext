# AfterText

A username-based, dark-mode direct messenger built as a static HTML app with Supabase for authentication, storage, and realtime messaging.

## Important notes

- This is a starter project, not a hosted service. It will not send messages until you create and configure a Supabase project.
- Use it only where you are allowed to access messaging sites and services. It is not designed to bypass school network or device restrictions.
- Don't share private information with people you don't know. Messages are stored in your Supabase database.
- This username-only starter uses a generated email alias (`username@aftertext.invalid`) with Supabase Auth. It does not provide password reset or email verification. Use unique passwords and do not reuse personal or school passwords.
- Do not put a Supabase `service_role` key in browser files. Only the anon/public key belongs in `config.js`.

## 1. Create the Supabase project

1. Create a project at https://supabase.com/ .
2. Open **SQL Editor** in the project dashboard.
3. Paste all of `schema.sql` and run it.
4. In **Authentication -> Providers -> Email**, turn off email confirmations for this username-only demo.
5. In **Project Settings -> API**, copy the Project URL and anon/public key.

## 2. Configure the app

Open `config.js` and replace:

- `YOUR_SUPABASE_PROJECT_URL`
- `YOUR_SUPABASE_ANON_KEY`

Save the file. Never use the `service_role` key.

## 3. Run it

For local testing, open a terminal in this folder and run:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

You can also host the static files on a normal static web host you control. A browser opened directly from `file://` may restrict some features, so use a local or hosted web server.

## 4. Create accounts and chat

1. Create an account with a username (3–20 letters, numbers, underscores) and password (at least 8 characters).
2. Have another person open the same hosted app and create their own username.
3. Search for their username and open the conversation.
4. Messages appear live while both people are online.

## Files

- `index.html` — app layout
- `styles.css` — dark interface
- `app.js` — account, search, conversation, and message behavior
- `config.js` — Supabase project settings
- `schema.sql` — database tables, security policies, and realtime setup
