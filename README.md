# Kallubi Wallet (Android)

**v1.0.4** — Downloads and SHA-256 checksums: [kallubi-bsv-explorer.de](https://kallubi-bsv-explorer.de)

Non-custodial **Android** wallet for Bitcoin SV (BSV), built with Expo / React Native (TypeScript). Same feature set and the same wallet rules as the desktop wallet.

Project under the Kallubi name. Not affiliated with the BSV Association. Unofficial client.

## Disclaimer (liability notice)

This software is provided **"AS IS", without warranty of any kind**, express or implied (see sections 7 and 8 of the [Apache License 2.0](LICENSE)). It is not financial, legal or investment advice. The authors are not liable for any loss or damage arising from its use, including loss of funds. You are responsible for your seed, password and backups. Start with a small amount.

The app shows the liability notice in German and English at first start (it must be accepted) and keeps it under **More → Legal**. The same text is in [`DISCLAIMER-download-page.md`](DISCLAIMER-download-page.md).

## What it does

- BIP39 12-word seed, optional extra word (passphrase), or WIF import
- Kallubi derivation or BIP44 (including Electrum / Centi-style scan)
- Mainnet and testnet
- Send, receive, QR codes, history, address book, PIN and biometric unlock
- Encrypted backups (import and export)
- Buying BSV through a third-party exchange (reached through a Kallubi proxy; the app only sends your receiving address and order details, never keys). The proxy source is in `worker/`. Selling is not part of 1.0.4.
- Offline signing support
- German / English UI

## Where to look first

1. Seed and key storage: `src/services/wallet.ts`, `crypto.ts`, `nativeKdf.ts`, `storage.ts`, `walletRecord.ts`, `secretLike.ts`, `passphrase.ts`
2. Building and signing transactions, fees, dust, change: `send.ts`, `fee.ts`, `feePlan.ts`, `hdChange.ts`, `changeStore.ts`, `offline/`, `src/features/offline/`
3. Sending and broadcasting: `chain.ts`, `node.ts`, `httpSafe.ts`, `network.ts` (all in `src/services/`)
4. PIN, lockout, screen protection: `pin.ts`, `pinCore.ts`, `unlockThrottle.ts`, `bio.ts`, `src/context/WalletContext.tsx`, `plugins/with-flag-secure.js`, `plugins/with-touch-guard.js`
5. Buying flow and proxy: `swap*.ts` in `src/services/`, `src/features/swap/`, `worker/`
6. Signed in-app updates: `src/services/update.ts`, `src/features/update/`

## Security model

See [SECURITY.md](SECURITY.md). Keys never leave the device. There has been no paid security review. Read the code and build it yourself if you need that bar.

## Build and run

Needs Node.js 20+ and npm. An Android build also needs a JDK 17 and the Android SDK.

```bash
git clone https://github.com/KallubiBSV/kallubi-wallet-android.git
cd kallubi-wallet-android
npm ci
npx expo start                 # development
```

Release APK (arm64):

```bash
CI=1 npx expo prebuild --platform android --clean --no-install
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Build-time switches (no secrets): `EXPO_PUBLIC_KALLUBI_SWAP=1` and `EXPO_PUBLIC_KALLUBI_SWAP_URL=<proxy base URL>` enable the buying tab. Signing uses a keystore that is **not** part of this repository; point `KALLUBI_KEYSTORE_PROPERTIES` to your own properties file (see `plugins/with-release-config.js`). The generated `android/` folder is git-ignored.

## Running tests

The tests run offline with throwaway keys and the public BIP39 test vector (`abandon … about`). They never touch real funds.

```bash
npm ci
npm test                 # unit tests
npx tsc --noEmit -p .    # type check
npm run security-check   # domain allow-list, manifest and source checks
```

## Report a vulnerability

Please report security problems **privately**. See [SECURITY.md](SECURITY.md). Never send a real seed, key or funded wallet.

## License

Apache License 2.0 — see `LICENSE` and `NOTICE`.

The name “Kallubi” and the logos are not licensed under Apache-2.0. The `@bsv/sdk` package is under the Open BSV License (not Apache-2.0); see `NOTICE`.
