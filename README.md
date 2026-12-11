# wdk-x402-demo

> Status: first draft. Only `seller-api/` is implemented so far.

A demo for [`wdk-protocol-x402-evm`](../wdk-protocol-x402-evm). It installs the module from a tarball (`npm pack`), like any other app would.

## Folders

| Folder | What goes here |
| --- | --- |
| `seller-api/` | A small API that charges 0.02 test USDC for `GET /report`. |
| `sqlite-store/` | A store that keeps payments in SQLite, so they survive a restart. |
| `clients/` | `manual.ts` (all steps by hand), `with-module.ts` (uses the module) and `with-wdk-native.ts` (uses it inside WDK Core). Same rules, same results. |
| `controlled-cases/` | Cases we cannot easily make on a real network: a second network, parallel calls, a lost response. `controlled-cases/native/` has the policy cases of the WDK Core flow. |

The plan and the owner of each folder are in the module repo: `docs/task-split.md`.

## Seller API

`GET /report` costs 0.02 USDC (`20000` units) on Base Sepolia. Without payment it answers `402` with the offer. With a valid payment it answers `200` with the report and the receipt (`PAYMENT-RESPONSE` header and `receipt` in the body). It never answers with a redirect.

```bash
npm ci
cp .env.example .env        # set PAY_TO to a test wallet address
node --env-file=.env seller-api/index.js
curl -i http://localhost:4021/report   # 402 + PAYMENT-REQUIRED header
```

The seller only receives money: it needs `PAY_TO` (an address) and no private key.

| Variable | Default | What it does |
| --- | --- | --- |
| `PAY_TO` | required | Address that receives the payments. |
| `PRICE_UNITS` | `20000` | Price in minimum units (`20000` = 0.02 USDC). |
| `NETWORK` | `eip155:84532` | Only Base Sepolia has a known USDC for now. |
| `MODE` | `public` | `public` uses the public x402 facilitator. `simulated` settles in memory. |
| `FACILITATOR_URL` | `https://x402.org/facilitator` | Used only in `public` mode. |
| `PORT` | `4021` | |
| `SIMULATED_DELAY_MS` | `0` | `simulated` only: wait before settling. |
| `SIMULATED_LOSE_RESPONSE` | `false` | `simulated` only: settle, then drop the connection without answering. |

`simulated` mode makes up the transaction hash and checks the authorization fields but not the signature, so its `200` proves nothing on chain. Use `public` for a real payment with a hash you can look up.

## Install the module from a tarball

The demo consumes the module like a third party would: from the tarball of `npm pack`, never from its source. No `.tgz` is committed and `package.json` has no path of this machine.

```bash
npm ci
npm run install:module   # npm pack ../wdk-protocol-x402-evm into .pack/ (ignored by git), then npm install --no-save
```

Run it again after every change in the module. `npm ci` or a plain `npm install` removes the module, because it is not in `package.json`.

## Client with the module

`clients/with-module.ts` creates the client with a declarative config (networks, rules, budget, SQLite store, events) and makes three calls to `GET /report` with price 0.02 USDC and a daily limit of 0.05: two payments, and the third one is blocked before signing. Node 24 runs the `.ts` file directly, with no build. `npm run typecheck` checks it against the types of the installed package.

```bash
# the seller from the previous section running, and in .env: BUYER_PRIVATE_KEY, RPC_URL, SELLER_URL, PAY_TO
node --env-file=.env clients/with-module.ts
```

`clients/demo-account.ts` is a small stand-in for the WDK account (a viem account with the key of `BUYER_PRIVATE_KEY`). A real app passes its WDK account instead.

Output, one line per attempt, without colors, signatures, keys or URLs with parameters. `manual.ts` prints the same format:

```
attempt <n> | <paymentId> | <settled|blocked|pending|released|free|error> | <detail>
signatures: <n>
```

| Status | Detail |
| --- | --- |
| `settled` | `0.02 USDC tx=<txHash>` |
| `blocked` | the `PaymentErrorCode` (for example `DAILY_BUDGET_EXCEEDED`): rejected before signing |
| `pending` | the reason: the money may have moved, reconcile it before paying again |
| `released` | the kind of evidence that closed it |
| `free` | `no payment required` |
| `error` | the message of an error that happened before any payment |

`signatures: <n>` counts the `signed` events of this run.

```
attempt 1 | with-module-1 | settled | 0.02 USDC tx=0x...
attempt 2 | with-module-2 | settled | 0.02 USDC tx=0x...
attempt 3 | with-module-3 | blocked | DAILY_BUDGET_EXCEEDED
signatures: 2
```

The `paymentId`s are fixed (`with-module-1` to `-3`). Running the script again with the same `STORE_PATH` returns what is already stored and does not pay again (`signatures: 0`): that is the idempotency of the module. To start over, use another `STORE_PATH` or delete the file. The budget id is `with-module`, so it never mixes with the other client.

Tests: `npm test`, with Node 24 because the client tests run the `.ts` files directly. `clients/with-module.test.js` runs the client against the simulated seller and a fake RPC, and needs the module installed with `npm run install:module` first. `seller-api/codec-compat.test.js` imports the buyer module source from `../wdk-protocol-x402-evm` (test only), so both repos must sit side by side with their dependencies installed.

## Client on WDK Core

`clients/with-wdk-native.ts` pays with a real WDK account: it creates `new WDK(seed)`, registers the EVM wallet, gets the account with `wdk.getAccount`, registers `X402ProtocolEvm` on it and creates the client with `createNativeAuthorizer`. The app still calls `client.fetch(url, { paymentId })`. Same rules, same output and same three attempts as `with-module.ts`, with its own budget id (`native`) and store (`./data/native.sqlite`, or `STORE_PATH`). The `paymentId`s are `with-wdk-native-1` to `-3`.

It needs the forks and the module installed from tarballs, because Core with `getX402Protocol` is not published yet:

```bash
npm ci
npm run install:forks   # npm pack of ../wdk, ../wdk-wallet, ../wdk-policies and ../wdk-protocol-x402-evm into .pack/, plus @tetherto/wdk-wallet-evm from npm, in one npm install --no-save
npm ls @tetherto/wdk-wallet --all   # one copy only, deduped under the other packages
```

Run it again after a change in any of them. `install:forks` also installs the module, so `install:module` is not needed. Running either of them after the other removes what the first one installed.

```bash
# the seller running, and in .env: BUYER_SEED_PHRASE, RPC_URL, SELLER_URL, PAY_TO
node --env-file=.env clients/with-wdk-native.ts
```

The seed phrase comes only from `BUYER_SEED_PHRASE`; use a throwaway test one. A new seed is a new account, with no USDC. The client prints `buyer address: 0x...` to stderr (stdout keeps the format above): send it Base Sepolia USDC (at least 0.04 for the two payments) and run it again. If `.env` sets `STORE_PATH` for another client, change it or remove it for this one.

`clients/with-wdk-native.test.js` runs it against the simulated seller and a fake RPC. It needs `npm run install:forks` first and does not need funds.

## Policy cases on WDK Core

`controlled-cases/native/` shows, with tests, the two policy evaluations of an x402 payment on Core (`authorizePayment` and `signTypedData`) and that without policies the limits of the module still apply. Each case uses the real Core, a `wdk-wallet-evm` account, `wdk-policies`, the SQLite store and the simulated seller, with a fake RPC and a throwaway seed. It needs `npm run install:forks` first and no funds:

```bash
npm run test:native
```

`setup.js` builds one case. A Core middleware wraps `signTypedData` of the raw account **before** `WdkPolicies.attach`, so the signature counter sits under the policies and counts only what a policy let through. Every rejection is checked for three things: signatures, rows in the store and requests to the seller that carry a payment (the first request, which only asks for the price, is not one).

| Test | What it proves |
| --- | --- |
| `registration.test.js` | With accounts 0 and 1, each gets an `X402ProtocolEvm` bound to its own address (the signature is recovered to that address). A protocol that is not registered rejects with `PROTOCOL_UNAVAILABLE` before reserving anything. |
| `policies.test.js` | A policy denies by origin in `authorizePayment`: `POLICY_DENIED`, `PolicyViolationError` with `policyId` and `ruleName`, nothing reserved or signed. A policy allows `authorizePayment` and denies `signTypedData`: rejected before signing, reservation released, and a new `paymentId` pays. A policy with no rule for `authorizePayment` denies by default (`NO_APPLICABLE_RULE`). With both operations allowed the payment goes through and the counter reads 1. |
| `without-policies.test.js` | With no policies, the third payment is `DAILY_BUDGET_EXCEEDED` and an origin outside the list is `ORIGIN_NOT_ALLOWED`, both with 0 signatures. |

## Client by hand

`clients/manual.ts` does the same as `with-module.ts` without the module. It reads the 402 with the x402 SDK, applies the rules (origin, recipient, 0.02 per payment, 0.05 per day), reserves in the SQLite store, signs with the account, sends the payment and records the result. It imports nothing from `wdk-protocol-x402-evm`, so it runs without `npm run install:module`. It uses its own `budgetId` (`manual`) and its own store file (`STORE_PATH`, default `./data/manual.sqlite`). It prints the format described above, with the `paymentId`s `manual-1` to `-3`.

```bash
# same .env as with-module.ts; Node 24 runs the .ts file directly
node --env-file=.env clients/manual.ts
```

Running it again with the same store prints what is stored, without paying or signing.

`clients/manual.test.js` runs it against the simulated seller and a fake RPC, and does not need the module. `npm run typecheck` does need it, because the account type of `clients/demo-account.ts` comes from the module package.

## Forks: one wallet copy and the Node/Bare smoke

Core finds the `X402Protocol` base class with `instanceof`. If two copies of `@tetherto/wdk-wallet` are installed, `instanceof` fails without any error and the protocol is not found. After `npm run install:forks`:

```bash
npm run check:single-wallet   # fails, listing the copies, if @tetherto/wdk-wallet is installed more than once
```

No `overrides` are used: `@tetherto/wdk-wallet-evm` asks for `@tetherto/wdk-wallet` `1.0.0-beta.28` exactly and the fork has that same version, so npm keeps one copy. An `overrides` entry for the tarball would write a path of this machine into `package.json`, and `install:forks` uses `--no-save` so that `package.json` stays clean. `check:single-wallet` is the guard if that stops being true.

`controlled-cases/native-smoke.js` registers `X402ProtocolEvm`, the real protocol of the module, with `wdk.registerProtocol`, asks for it with `getX402Protocol` and calls `authorizePayment` twice: with a policy that allows it (1 signature) and with one that denies the signature (`rejected` with `POLICY_DENIED`, the policy error kept as the cause, 0 signatures and the reservation released). It also checks that `structuredClone` keeps a `bigint`, which `wdk-policies` relies on in every call. It uses no Node-only module, so it runs on both runtimes, with a throwaway seed and no network:

```bash
node controlled-cases/native-smoke.js     # Node 22.21 or newer, and Node 24
bare controlled-cases/native-smoke.js     # Bare for desktop
```

Install Bare outside this project (for example `npm install -g bare`, or in a folder of its own): `npm install --no-save bare` here would remove the forks. `scripts/check-single-wallet.test.js` runs the check against two small projects, one with a single wallet and one with a second copy.

## Evidence: what ran on Base Sepolia and what ran in a controlled setup

"Controlled" means a simulated seller and facilitator (`MODE=simulated`) or no network at all: no real chain and no money. "Base Sepolia" means the public x402 facilitator and test USDC.

Controlled setup (Node 22.23.5; the forks and the module installed from tarballs with `npm run install:forks`):

| What | Where it ran | How to repeat | Result |
| --- | --- | --- | --- |
| The three forks and the module, one copy of the wallet | local, from tarballs | `npm run check:single-wallet` | one copy: `@tetherto/wdk-wallet` 1.0.0-beta.28 |
| Policy cases on WDK Core (deny by origin, deny the signature, default-deny, not registered, no policies) | controlled, simulated seller | `npm run test:native` | 8 of 8 |
| `with-wdk-native.ts` against the simulated seller: two payments and a third blocked before signing; a second run with the same store signs nothing | controlled, simulated seller | `npm test` | 100 of 100 |
| `native-smoke.js` with the real `X402ProtocolEvm`: allowed payment signs once, a denied signature gives `POLICY_DENIED` with 0 signatures | Node 22.23.5, Node 24.22.3, Bare 1.39.0 | `node` / `bare controlled-cases/native-smoke.js` | OK on the three |
| Types and style | local | `npm run typecheck`, `npm run lint` | clean |

Bare: only `native-smoke.js` runs on Bare today, which covers the native protocol and the policies. `createX402Client`, and with it the three clients in `clients/`, does not run on Bare yet: Bare's `URL` has no `searchParams.sort` (and no `origin` before Bare 1.40), which the client uses. A fix of about six lines was measured and is listed as a decision for Tether, not applied here.

Base Sepolia (2026-12-11, Node 22.23.5, seller in `MODE=public` with the `https://x402.org/facilitator` facilitator, test USDC from the Circle faucet, a new test wallet for each of the two buyer kinds):

| Client | Payment | Transaction |
| --- | --- | --- |
| `manual.ts` | `manual-1` | [0xd3a00d29…887aac57](https://sepolia.basescan.org/tx/0xd3a00d29b5af308801f49e360435698b3c44cdb3fe7d16c6b42b5018887aac57) |
| `manual.ts` | `manual-2` | [0x1b83db50…3d1d4404](https://sepolia.basescan.org/tx/0x1b83db50295bb65cbcc7cf6af30f6e6722f23a1edfccdc23254ca1a53d1d4404) |
| `with-module.ts` | `with-module-1` | [0xb6f882f7…48f6a162](https://sepolia.basescan.org/tx/0xb6f882f749f39ee09e28aa82f73e4557fdf7132e9b7e4603dbb6d25448f6a162) |
| `with-module.ts` | `with-module-2` | [0x32eea8e3…489618af](https://sepolia.basescan.org/tx/0x32eea8e37f48c7226d64b5b75a853cc55828ce88cc0ff95d38fb9915489618af) |
| `with-wdk-native.ts` | `with-wdk-native-1` | [0x9db9a6de…2725d270](https://sepolia.basescan.org/tx/0x9db9a6de13bfa507371bb05d974926ddd21246437f3d2a22f65f123f2725d270) |
| `with-wdk-native.ts` | `with-wdk-native-2` | [0x3397e257…91706ed0](https://sepolia.basescan.org/tx/0x3397e2573940539a8c1c6a7af2e3a00710f9f41bda589b8aaa76b02a91706ed0) |

Each client printed two `settled` payments of 0.02 USDC, a third attempt `blocked | DAILY_BUDGET_EXCEEDED` before signing, and `signatures: 2`. Run again with the same `STORE_PATH`, each printed the same lines and `signatures: 0`. Each client ran with its own `STORE_PATH`. All six transactions were checked on a block explorer: status success, a USDC transfer of 20000 units (0.02) from the buyer to `PAY_TO`, and an `AuthorizationUsed` event with the nonce kept in the store. The facilitator sent the transactions, not the buyer, so the buyer needs no ETH.

To repeat it, fund two new test wallets with Base Sepolia USDC and put `PAY_TO`, `BUYER_PRIVATE_KEY` and `BUYER_SEED_PHRASE` in `.env` (see `.env.example`), start `node --env-file=.env seller-api/index.js` and run each client with its own store, for example `STORE_PATH=./data/manual.sqlite node --env-file=.env clients/manual.ts`.
