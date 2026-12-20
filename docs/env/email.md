# Email service

Registration OTP, password recovery links, temporary passwords and review results go through one adapter,
`src/lib/email/`. The provider is chosen by environment variables only. It is called over HTTPS because Render's free
plan blocks the SMTP ports.

## Settings (on Render: Environment; never in the repository or in chat)

| Name | Value |
|---|---|
| `HAB_EMAIL_MODE` | `brevo` or `resend` (`dev-outbox` on a laptop only; production refuses it) |
| `BREVO_API_KEY` or `RESEND_API_KEY` | the API key of that provider |
| `HAB_EMAIL_FROM` | the sender address verified at the provider |
| `HAB_EMAIL_FROM_NAME` | optional, default `Hanoi Artisan Bridge` |
| `HAB_PUBLIC_URL` | optional: https address used in links. Empty: `NEXT_PUBLIC_APP_URL` if it is https, then `RENDER_EXTERNAL_URL`, which Render sets |

If one of the required values is missing, the app behaves as if email were not configured: the pages say so, the buttons
are disabled and the API answers 503 "Email chưa được cấu hình".

## Connect Brevo (a team member does this)

1. Create a Brevo account and verify the sender address (a team mailbox, not a personal one).
2. Create an API key (API keys, not an SMTP key). If Brevo limits API calls to known IP addresses, allow the address of the
   Render service, otherwise every send is refused.
3. Enter the settings above in Render and redeploy.
4. Register with a mailbox you can open, and check the Spam folder too. Without a domain of its own, Brevo replaces the
   sender address, so messages may land there.

## Change to Resend later

Verify the team's domain at Resend, set `HAB_EMAIL_MODE=resend`, `RESEND_API_KEY` and `HAB_EMAIL_FROM` (an address of that
domain), and redeploy. No code changes.

## Behaviour

- The admin popup "Tạo tài khoản": the account is saved first; when the send fails the account stays and the admin is told
  (spec-AUT §10 #23).
- OTP and admin password resets: when the send fails, nothing is saved and the user sees
  "Chưa gửi được email. Vui lòng thử lại sau." (502).
- Password recovery: the answer is the same for known and unknown emails and for a failed send. Failures are only in the
  server log (`email provider refused or did not answer`, with the HTTP status, never the address or the key).
- Review decisions are always saved; the notification records `Success` or `Fail` for the email.
- Addresses ending in `.invalid` or `.test` (the synthetic accounts) are never sent to.
- Recovery limits: 3 requests per email and 5 per IP address in 15 minutes (spec-AUT FR-011).
