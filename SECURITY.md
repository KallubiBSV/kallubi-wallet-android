# Security

## What this wallet does

- Non-custodial Android wallet for Bitcoin SV (BSV).
- Keys are derived on the device (BIP39 seed, optional passphrase, or a WIF/key import).
- The encrypted wallet stays in app storage; the PIN (if set) is kept in Android Keystore-backed secure storage and only wraps the wallet password.

## Hardening in 1.0.4

- Wallet files: AES-256-GCM with scrypt (N=2^15, r=8, p=1). Older formats are still readable and are re-encrypted after a successful unlock.
- PIN (6 digits): same scrypt parameters as the wallet file. A PIN created with the older PBKDF2 (50 000 iterations) is verified first, then rewritten as scrypt; if rewriting fails, the old PIN record is left in place and the wallet itself is not touched. After 5 wrong PINs the PIN record is deleted and only the password remains. The PIN is a convenience lock, not a substitute for a strong password. Unlocking with a PIN typically takes about 1–2 seconds on a mid-range phone.
- Re-authentication before every send (biometrics, then PIN, then password). Wrong-password lockout (4 free tries, then 30 s doubling up to 1 h).
- TLS: only HTTPS, no cleartext. The app trusts **system certificate authorities only** (no user-installed or MDM/corporate extra CAs). A corporate TLS proxy or filter that requires its own installed certificate will not be able to connect – this is intentional for a wallet.
- Swap (when the build includes it) talks only to the proxy host compiled into the app. There is no setting to enter a custom swap-server URL.
- On the send screen and on password/PIN screens, touches that come through an overlay (fully or partially obscured) are rejected (`filterTouchesWhenObscured` / `FLAG_WINDOW_IS_OBSCURED`). Other screens are left alone so a blue-light filter is less likely to block the whole app.
- `FLAG_SECURE` (no screenshots or recents preview), `allowBackup=false`, no cleartext traffic, no deep-link entry, autofill and spell-check off on secret fields, clipboard cleared after a secret import (Android 12+ may show a one-time “app read the clipboard” notice).
- Signed in-app updates (Ed25519 over raw bytes, pinned key, host pin, rollback protection, SHA-256 and size checks).

## Honest limits

- JavaScript cannot reliably wipe strings from memory (best effort for `Uint8Array` key and plaintext buffers).
- The PIN remains a convenience lock: someone who can extract the Keystore-protected PIN record can still try 10^6 PINs offline; scrypt makes that slow.
- There has been no paid security review. Read the code and build it yourself if you need that bar.

## Reporting a problem

Email **Kallubi@proton.me**. Do not open an issue that contains a seed, WIF, or a screenshot of a funded wallet.
