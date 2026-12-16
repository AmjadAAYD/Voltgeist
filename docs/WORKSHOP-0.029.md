# Voltgeist Workshop deployment · 12 December 2026

The desktop app uses https://api.voltgeist.app for Workshop calls. Its owner link opens [the admin console](https://workshop.voltgeist.app/admin) in the default browser. Cloudflare Access handles the sign-in. No owner credentials belong in the app.

## Production change

Worker `x20ctl-workshop` kept its existing service name, D1 database, bindings and Access rules. Deployment `1e14ea70-a0ff-4a20-8a0a-7c38b8168b92` activated version `c1ad4b85-fab1-469d-8d18-056b199d2f71`. Previous version `26af34e4-907f-4393-8b58-eba7b6ca4bb7` predates the channel fix. No migration was needed. Older posts stored under general stay there.

Before redeploying from another checkout, reconcile that checkout with the active Worker. The older admin checkout differs from production. In the public channel array used for both reading and posting, keep these two entries before setups-help.

```js
{ id: "gamesir", name: "gamesir", topic: "GameSir controllers, profiles and support" },
{ id: "easysmx", name: "easysmx", topic: "EasySMX controllers, profiles and support" },
```

Keep Voltgeist in general and announcement descriptions, Community messages and moderation notices. Keep the owner-only announcement rule, direct-message checks, existing API headers and account identifiers. The desktop source archive omits the private Worker and its configuration.

## Checks

- GET `/api/community/lounge?channel=gamesir` and repeat for easysmx and general. Each response must echo the requested channel and list six public channels.
- GET `/api/community/news` returned HTTP 200 with posts, polls, challenges and notes. The anonymous owner URL returned HTTP 302 to Cloudflare Access.
- Local handler tests used simulated accounts and storage for six channels, owner-only announcements and disallowed direct messages. No production posts, claims or moderation actions were made.
- Signed-in owner actions and live publishing still need a test account. Current item validation supports x20-pro, x20, d10, x10, x15, x05-pro, dune-8k and generic-xinput. Native lighting, vibration and display sharing is limited to X20 Pro. The new chat channels do not expand this list.
