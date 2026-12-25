# Deployment

How to host Faultline on Vercel, Neon and Cloudflare. Each step needs an account there. Do them in this order.

## 1. Put the code on GitHub

Fork this repository or push your own copy, and check that all jobs in the Actions tab are green.

## 2. Deploy the web app on Vercel

1. On vercel.com choose "Add New", then "Project", and pick the repository.
2. Set **Root Directory** to `apps/web`. Vercel finds pnpm and Next.js by itself.
3. Press Deploy. Without any settings, the landing page and single-player editor work.

At this point the app is online for single players. The next steps add accounts and rooms.

## 3. Realtime server on Cloudflare

1. Create a free account on cloudflare.com.
2. In the `deploy` script of `apps/realtime/package.json`, change the address after `ALLOWED_ORIGINS:` to the address of your web app. The value in `wrangler.jsonc` is only for local work.
3. Run `pnpm --filter @faultline/realtime exec wrangler login`, then `pnpm --filter @faultline/realtime run deploy`. Note the address it prints.

## 4. Database on Neon

The short way is through Vercel, after the first step of part 5. It stores the address in the project:

`vercel integration add neon --name faultline-db --billing-plan free_v3 --meta auth=false -e production --no-env-pull`

Or create a project on neon.com and copy the **pooled** connection string.

## 5. Connect the three

1. Install the Vercel command line with `npm install -g vercel`, then run `vercel login` and `vercel link` in this folder.
2. On Vercel, under Settings, Environment Variables, add the two addresses for Production: `BETTER_AUTH_URL` is the web app and `REALTIME_URL` is the realtime server, both with https.
3. Run `vercel env run -e production -- node scripts/connect.mjs`. It asks for the connection string if Vercel does not have it. Then it creates the tables, makes the secret keys `ROOM_SECRET` and `BETTER_AUTH_SECRET`, and stores them. Running it again makes new keys, which signs everyone out.
4. Deploy the web app again.

## 6. Sign in with GitHub (optional)

1. On GitHub, open Settings, Developer settings, OAuth Apps, New OAuth App.
2. Homepage: the address of the web app. Callback: `<address>/api/auth/callback/github`.
3. Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` on Vercel and deploy again. The button appears by itself.

## 7. Check the result

1. Open the site in two different browsers, share a design by link, and move something.
2. Create an account and check that a design made before is in it.
3. In [README.md](../README.md), add the address and remove the first limitation.

## Optional: explanations by Claude

The reviewer works without this. With a key, a button "Explain with AI" appears.

1. Create an API key in the [Claude Console](https://platform.claude.com/). Every answer costs money, so set a monthly spend limit there.
2. Add it as `ANTHROPIC_API_KEY` in the settings of the web app in Vercel, and deploy again.
3. Open a design with a weak point and press "Explain with AI". This was only tested with an imitated API, never with a real key.

The model used, Claude Opus 5.6, requires that Anthropic keeps requests for 30 days. Only settings are sent, no names.
