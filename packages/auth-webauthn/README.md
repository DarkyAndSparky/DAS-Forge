# @das-forge/auth-webauthn

Physical key / passkey (WebAuthn, FIDO2) as a second factor. Own code on `node:crypto`, no dependencies. Kept out of the core on purpose: not every application needs it, and it has not been independently reviewed. **Do not switch it on in production before such a review** (see `docs/internal/webauthn-audit.md` in the repository).

- Attestation `none` only; keys ES256, EdDSA, RS256.
- Single-use challenges (2 minutes), key looked up by user + id, origin / RP ID / presence / user-verification / backup-flag checks, a signature counter that goes back blocks the key.
- Tables `webauthn_credentials` and `webauthn_challenges` are created on first use (SQLite and PostgreSQL through the core's async database contract).

```js
import { createWebAuthn } from '@das-forge/auth-webauthn';
const wa = createWebAuthn({ db, rpId: 'app.example.ru', origins: ['https://app.example.ru'], requireUserVerification: true });
const { challengeId, options } = await wa.registrationOptions(user);   // options -> navigator.credentials.create
await wa.finishRegistration(user, challengeId, browserResponse, { name: 'YubiKey' });
const a = await wa.authenticationOptions(user);                        // -> navigator.credentials.get
await wa.finishAuthentication(user, a.challengeId, browserResponse);   // throws WebAuthnError with a code
```

Works with any FIDO2 key, including the Russian Rutoken MFA.

## Sign-in routes, administration, console
- `createWebauthnHandlers({ webauthn, findUserByName, getUser })` gives plain `(req, res)` handlers: `registerBegin`, `registerFinish`, `loginBegin`, `loginFinish`, `list`, `rename`, `remove` (mount them behind the JSON parser, the core's session middleware and CSRF). Sign-in is "login name first"; an unknown login, a wrong key and a replayed answer get the same refusal. A key is one strong factor; `requireSecondFactor: true` (off by default) with `hasSecondFactor(userId)` leaves a user who has a second factor in the core's pending-MFA session. Tested end to end (real Express, the core's sessions, real HTTP, a software key).
- Administration: `createAdmin({ extensions: [webauthnAdminExtension({ webauthn })] })`; console: `registerWebauthnCommands(cli, { webauthn })` (`webauthn list|remove`).
- Passkeys (sign-in without a login name): register with `registrationOptions(user, { discoverable: true })` (handler: `POST .../begin` with `{ passkey: true }`); sign in with
  `discoverableOptions()` + `finishDiscoverable(challengeId, response)`, or the handlers `loginBegin`/`loginFinish` with no `username`. The browser offers the keys it holds for the site;
  user verification (PIN or biometrics) is always required; the person is found by the key id and the `userHandle`, which must match the key's owner. Keys registered the ordinary way are not passkeys and need the login name.
- Not yet: tested with a real key, independent review.
