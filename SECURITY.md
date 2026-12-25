# Security

DeviceTally runs on your own Cloudflare account; there is no shared service holding anyone's data. See [docs/privacy.md](docs/privacy.md) for what is collected and where it goes.

## Reporting a vulnerability

Please report security issues privately through GitHub: **Security → Report a vulnerability** on this repository. Please don't open a public issue. You'll get a reply within a few days.

## What to know

- App updates are signed; the app checks the signature before installing.
- Tracker downloads are checked against `checksums.txt`, which is signed with Sigstore cosign by the release workflow. On a Mac a tracker that updates itself takes the signed tracker from inside the release's app instead, and accepts it only with DeviceTally's signature and the release's version or a newer one; the checksum-verified download is the fallback when a release has no such tracker, after seven failed tries to fetch it (three days at the least), or when somebody asks for it with `devicetally update --plain`.
- The Cloudflare API token used to create or update your server is used once and never stored.
- The admin session is kept on your computer in a file only your user can read.
