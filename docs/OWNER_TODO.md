# For the owner

Steps that need your accounts, in this order. Everything else already works locally.

## 1. Put the code on GitHub

1. Create an empty repository on github.com.
2. In this folder run `git remote add origin <address>` and then `git push -u origin main`.
3. Open the Actions tab and check that all jobs are green.

## 2. Deploy the web app on Vercel

1. On vercel.com choose "Add New", then "Project", and pick the repository.
2. Set **Root Directory** to `apps/web`. Vercel finds pnpm and Next.js by itself.
3. Press Deploy. Without any settings, the landing page and single-player editor work.
