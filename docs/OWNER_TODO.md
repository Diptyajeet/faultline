# For the owner

Steps that need your accounts, in this order. Everything else already works locally.

## 1. Put the code on GitHub

1. Create an empty repository on github.com.
2. In this folder run `git remote add origin <address>` and then `git push -u origin main`.
3. Open the Actions tab and check that all jobs are green. This is the first time that the project runs on Linux, so look closely.

## 2. Deploy the web app on Vercel

1. On vercel.com choose "Add New", then "Project", and pick the repository.
2. Set **Root Directory** to `apps/web`. Vercel finds pnpm and Next.js by itself.
3. Press Deploy. Without any settings, the landing page and single-player editor work.

At this point the app is online for single players. The next steps add accounts and rooms.

## 3. Database on Neon

1. On neon.com create a project and copy the **pooled** connection string.
2. In PowerShell, in this folder, create the tables:
   `$env:DATABASE_URL = "<connection string>"; pnpm db:migrate`

## 4. Realtime server on Cloudflare

1. Create a free account on cloudflare.com.
2. In `apps/realtime/wrangler.jsonc`, change `ALLOWED_ORIGINS` to the address of your web app, for example `https://faultline.vercel.app`.
3. Run `pnpm --filter @faultline/realtime exec wrangler login`, then `pnpm --filter @faultline/realtime run deploy`. Note the address it prints.
4. Make a secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. Store it: `pnpm --filter @faultline/realtime exec wrangler secret put ROOM_SECRET`

## 5. Settings on Vercel

Under Settings, Environment Variables, add these and then deploy again:

| Name | Value |
|---|---|
| `BETTER_AUTH_URL` | address of the web app, with https |
| `BETTER_AUTH_SECRET` | another random secret, made like the one in step 4 |
| `DATABASE_URL` | the connection string from step 3 |
| `REALTIME_URL` | the address from step 4 |
| `ROOM_SECRET` | the same secret as in step 4 |

## 6. Sign in with GitHub (optional)

1. On GitHub, open Settings, Developer settings, OAuth Apps, New OAuth App.
2. Homepage: the address of the web app. Callback: `<address>/api/auth/callback/github`.
3. Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` on Vercel and deploy again. The button appears by itself.

## 7. Check the result

1. Open the site in two different browsers, share a design by link, and move something.
2. Create an account and check that a design made before is in it.
3. In [README.md](../README.md), replace the sentence "Not deployed yet" with the address.

## Optional: a license

Without a license file, others may read the code but not use it. If you want to allow that, [choosealicense.com](https://choosealicense.com) explains the choices.

## Optional: explanations by Claude

The reviewer works without this. With a key, a button "Explain with AI" appears.

1. Create an API key in the [Claude Console](https://platform.claude.com/). Every answer costs money, so set a monthly spend limit there.
2. Add it as `ANTHROPIC_API_KEY` in the settings of the web app in Vercel, and deploy again.
3. Open a design with a weak point and press "Explain with AI". This was only tested with an imitated API, never with a real key.

The model used, Claude Opus 5.6, requires that Anthropic keeps requests for 30 days. Only settings are sent, no names.
