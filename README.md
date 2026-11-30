# Chimi Wangmo – portfolio

A static portfolio (`public/`) plus a small Cloudflare Worker (`src/worker.js`) that stores testimonials in a free D1 database.

| Path | What it is |
| --- | --- |
| `public/index.html` | The portfolio. Shows approved testimonials automatically. |
| `public/testimonial.html` | The page people use to write a testimonial (`/testimonial`). |
| `public/admin.html` | Your private review page (`/admin`). Password protected. |
| `src/worker.js` | The API: public list, submit form, password-protected admin. |
| `schema.sql` | Database tables, plus your existing LinkedIn recommendation. |
| `wrangler.jsonc` | Cloudflare configuration. |

Nothing is published until you approve it in `/admin`.

## One-time setup in Cloudflare

1. **Create the database.** Cloudflare dashboard > Storage & databases > D1 > Create. Name it `portfolio-testimonials`. Copy its **Database ID**.
2. **Create the tables.** Open the database > Console. Paste the whole of `schema.sql` and run it.
3. **Add the ID to the repo.** On GitHub, open `wrangler.jsonc`, click the pencil, replace `PASTE-YOUR-D1-DATABASE-ID-HERE` with the ID, and commit.
4. **Connect the repo to your Worker.** Workers & Pages > `portfolio` > Settings > Builds > Connect. Choose GitHub, this repository, branch `main`. Leave the build command empty. The deploy command stays `npx wrangler deploy`.
5. **Set the admin password.** Workers & Pages > `portfolio` > Settings > Variables and Secrets > Add. Type: **Secret**. Name: `ADMIN_PASSWORD`. Value: a long password nobody can guess (a passphrase of 4 to 5 random words is good). Deploy again after adding it.
6. Visit `/admin` on your site and sign in.

After that, every change you commit to GitHub deploys automatically.

## Day to day

- Someone sends a testimonial at `/testimonial`. You also get an email through Web3Forms.
- Open `/admin`, read it, reply to the person to confirm it is them, edit only what they agreed to, tick "confirmed", then **Approve and publish**.
- It appears on the site straight away. **Unpublish** or **Delete permanently** removes it.
- **Export backup** downloads everything as JSON.

## Privacy notes

- Email addresses are stored only to confirm identity. They are never sent to the public page.
- Each submission records which permissions were ticked and when.
- To remove someone's testimonial, delete it in `/admin`.
- Submissions are limited to 3 per hour per visitor, and 5 wrong admin passwords lock sign-in for 15 minutes. Visitor addresses are stored only as a salted one-way hash for 24 hours.

## Local testing (optional)

```
npm install
echo 'ADMIN_PASSWORD=choose-a-test-password' > .dev.vars
npx wrangler d1 execute portfolio-testimonials --local --file=schema.sql
npx wrangler dev
```
