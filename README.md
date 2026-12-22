# Next Level Indonesia

Website for nextlevelearning.com. Node 24, no dependencies.

- `public/index.html`: the site (English and Indonesian)
- `/admin`: briefs sent through the form, and the automatic articles
- `src/news.js`: at about 07:00, 12:00 and 18:00 WIB, reads RSS feeds and has Deplooy AI choose and summarise up to three stories

## Settings (Deplooy)

| Setting | Purpose |
|---|---|
| Volume at `/data` | Keeps briefs and articles across deploys |
| `ADMIN_USERS` | Admin logins, `name:password,name2:password2`. Never commit these. |
| Variables > Use Deplooy AI | Sets `DEPLOOY_AI_KEY`, which turns on the automatic articles |
| `AI_MODEL` | Optional, default `claude-haiku-5-5` |
| `NEWS_FEEDS` | Optional, `Name\|https://feed,Name2\|https://feed2` |

Run locally with `npm start`, test with `npm test`.
