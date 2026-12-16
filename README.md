<p align="center">
  <img
    src="docs/assets/hero.svg"
    alt="WDK x402 · wdk-x402-demo · pay for an API call, rules before the signature, one signature per payment, 5x less code · built by SpaceDev"
    width="900"
  />
</p>

<p align="center">
  <strong>An API that charges per call, and a WDK wallet that pays for it on its own, inside limits you set. Same call, three ways to integrate, 5× less code with the module.</strong>
</p>

<p align="center">
  <code>GET /report</code>
  &nbsp;·&nbsp;
  <code>0.02 USDC PER CALL</code>
  &nbsp;·&nbsp;
  <code>DAILY CAP 0.05</code>
  &nbsp;·&nbsp;
  <code>BASE SEPOLIA</code>
  &nbsp;·&nbsp;
  <code>TESTNET ONLY</code>
</p>

<p align="center">
  <sub>Node · SQLite with <code>node:sqlite</code> · <code>@x402/core</code> 2.33.0 · <code>viem</code> · module from npm, forks from <code>npm pack</code> tarballs</sub>
</p>

<p align="center">
  <sub>Repositories: <a href="https://github.com/SpaceUY/wdk-protocol-x402-evm"><code>wdk-protocol-x402-evm</code></a> &nbsp;·&nbsp; <code>wdk-x402-demo</code> (this repo) &nbsp;·&nbsp; <a href="https://github.com/SpaceUY/wdk-wallet"><code>wdk-wallet</code></a> &nbsp;·&nbsp; <a href="https://github.com/SpaceUY/wdk"><code>wdk</code></a> &nbsp;·&nbsp; <a href="https://github.com/SpaceUY/wdk-policies"><code>wdk-policies</code></a></sub>
</p>

## What this is

<p>
  A paid API and a wallet that pays for it by itself. The seller charges 0.02 USDC for <code>GET /report</code>;
  the buyer, a WDK account, reads the price, checks it against its rules and pays, all inside one
  <code>client.fetch</code>. The demo is the working example of
  <a href="https://github.com/SpaceUY/wdk-protocol-x402-evm"><code>wdk-protocol-x402-evm</code></a>, the x402 buyer
  module for WDK wallets, installed from npm like any other app would.
</p>

<p>
  It runs the same scenario three times: a client written by hand, one that uses the module, and one that uses the
  module inside WDK Core with a real WDK account. Reading the three side by side shows what the module takes off an
  integrator's hands. Two variants repeat the last two from a Safe.
</p>

<table>
  <tr>
    <td width="25%" valign="top">
      <strong>Seller</strong><br><br>
      <code>seller-api/</code><br><br>
      Charges 0.02 test USDC for <code>GET /report</code>. Public facilitator or simulated.
    </td>
    <td width="25%" valign="top">
      <strong>Store</strong><br><br>
      <code>sqlite-store/</code><br><br>
      Keeps payments in SQLite, so they survive a restart.
    </td>
    <td width="25%" valign="top">
      <strong>Clients</strong><br><br>
      <code>clients/</code><br><br>
      <code>manual.ts</code>, <code>with-module.ts</code>, <code>with-wdk-native.ts</code> and two Safe variants. Same rules, same results.
    </td>
    <td width="25%" valign="top">
      <strong>Controlled cases</strong><br><br>
      <code>controlled-cases/</code><br><br>
      Policy cases on WDK Core in <code>native/</code>, and the Node/Bare smoke <code>native-smoke.js</code>.
    </td>
  </tr>
</table>

<p>
  <code>scripts/</code> installs the forks from tarballs and checks that there is a single copy of
  the wallet.
</p>

## What you get

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>Money moves only when the rules allow it</strong><br><br>
      Origin, recipient, per-payment cap, validity and daily budget are checked before a signature exists. A call
      over the limit stops there: nothing signed, nothing spent.
    </td>
    <td width="33%" valign="top">
      <strong>A retry does not sign again</strong><br><br>
      The same <code>paymentId</code> and store return what was already recorded, even after a restart.
    </td>
    <td width="33%" valign="top">
      <strong>Same call, three integrations</strong><br><br>
      By hand (269 lines), with the module (53) or on WDK Core (66): the app still calls
      <code>client.fetch(url, { paymentId })</code>.
    </td>
  </tr>
</table>

<p>
  The buyer needs no ETH: the facilitator sends the transaction. The demo runs on Base Sepolia with test USDC.
  What was run and how to repeat it is in <a href="docs/evidence.md">docs/evidence.md</a>.
</p>

## The three clients

<p align="center">
  <img
    src="docs/assets/three-clients.svg"
    alt="manual.ts 269 lines, with-module.ts 53 lines, with-wdk-native.ts 66 lines, and what each leaves to the integrator"
    width="900"
  />
</p>

| Demo client | Lines of code | What the integrator sets up |
|---|---|---|
| `manual.ts` | 269 | Implements the payment flow directly. |
| `with-module.ts` | 53 | Configures the signer, spending rules, and store, then calls `client.fetch`. |
| `with-wdk-native.ts` | 66 | Registers the protocol on a WDK account and configures the native authorizer. The app uses the same `client.fetch` call, and WDK policies can govern both the payment intent and the signature. |

<p>
  The standalone and native clients delegate payment validation, budget reservations, and retries to the module.
  Both also expose reconciliation for pending payments, which the manual reference leaves to the caller. The counts
  are lines of code without blank lines or comments; <code>manual.ts</code> is a hand-written reference
  implementation.
</p>

## The scenario

<p align="center">
  <img
    src="docs/assets/scenario.svg"
    alt="Three calls at 0.02 USDC with a 0.05 USDC daily cap: two settle, the third is blocked before signing; a rerun with the same store signs nothing"
    width="900"
  />
</p>

Each client makes three calls to `GET /report` with price 0.02 USDC and a daily limit of 0.05: two payments, and the third one is blocked before signing. The output is one line per attempt, without colors, signatures, keys or URLs with parameters. The three clients print the same format:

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

`settled` means the seller's receipt said so; the client does not look the hash up on chain (in `simulated` mode the hash is made up). `free` means the seller did not answer `402`, whatever the status.

`signatures: <n>` counts the `signed` events of this run.

```
attempt 1 | with-module-1 | settled | 0.02 USDC tx=0x...
attempt 2 | with-module-2 | settled | 0.02 USDC tx=0x...
attempt 3 | with-module-3 | blocked | DAILY_BUDGET_EXCEEDED
signatures: 2
```

The `paymentId`s are fixed per client. Running a client again with the same `STORE_PATH` returns what is already stored and does not pay again (`signatures: 0`): that is the idempotency of the module. To start over, use another `STORE_PATH` or delete the file.

| Client | `paymentId`s | Budget id | Default store |
|---|---|---|---|
| `manual.ts` | `manual-1` to `-3` | `manual` | `./data/manual.sqlite` |
| `with-module.ts` | `with-module-1` to `-3` | `with-module` | `./data/with-module.sqlite` |
| `with-wdk-native.ts` | `with-wdk-native-1` to `-3` | `native` | `./data/native.sqlite` |
| `with-safe.ts` | `with-safe-1` to `-3` | `with-safe` | `./data/with-safe.sqlite` |
| `with-safe-native.ts` | `with-safe-native-1` to `-3` | `safe-native` | `./data/safe-native.sqlite` |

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
| `NETWORK` | `eip155:84532` | Base Sepolia, the network verified end to end. The seller knows its USDC contract. |
| `MODE` | `public` | `public` uses the public x402 facilitator. `simulated` settles in memory. |
| `FACILITATOR_URL` | `https://x402.org/facilitator` | Used only in `public` mode. |
| `PORT` | `4021` | |
| `SIMULATED_DELAY_MS` | `0` | `simulated` only: wait before settling. |
| `SIMULATED_LOSE_RESPONSE` | `false` | `simulated` only: settle, then drop the connection without answering. |

<blockquote>
  <code>simulated</code> mode makes up the transaction hash and checks the authorization fields but not the
  signature, so its <code>200</code> proves nothing on chain. Use <code>public</code> for a real payment with a hash
  you can look up.
</blockquote>

## Install

The demo consumes the module (`@space-uy/wdk-protocol-x402-evm`) like a third party would: from npm, at the exact version in `package.json`, never from its source.

```bash
npm ci
```

The Safe clients, the Core clients and the native cases also need the three forks, which are not published yet. `install:forks` packs them from the repos that sit next to the demo, with these folder names, as they are checked out:

```
wdk-x402-demo/
wdk/                     # install:forks
wdk-wallet/              # install:forks
wdk-policies/            # install:forks
wdk-protocol-x402-evm/   # only for seller-api/codec-compat.test.js
```

| Folder | Repository | Branch |
|---|---|---|
| `wdk-protocol-x402-evm` | [`SpaceUY/wdk-protocol-x402-evm`](https://github.com/SpaceUY/wdk-protocol-x402-evm) | `main` |
| `wdk` | [`SpaceUY/wdk`](https://github.com/SpaceUY/wdk) | `main` |
| `wdk-wallet` | [`SpaceUY/wdk-wallet`](https://github.com/SpaceUY/wdk-wallet) | `main` |
| `wdk-policies` | [`SpaceUY/wdk-policies`](https://github.com/SpaceUY/wdk-policies) | `main` |

No `.tgz` is committed and `package.json` has no path of this machine: the forks are installed with `--no-save`, so `npm ci` or a plain `npm install` removes them. To try an unpublished change of the module, install its tarball over the published one (`npm pack ../wdk-protocol-x402-evm`, then `npm install --no-save <tgz>`).

## Client with the module

`clients/with-module.ts` creates the client with a declarative config (networks, rules, budget, SQLite store, events) and runs the scenario above. Node 24 runs the `.ts` file directly, with no build. `npm run typecheck` checks it against the types of the installed package.

```bash
# the seller from the previous section running, and in .env: BUYER_PRIVATE_KEY, RPC_URL, SELLER_URL, PAY_TO
node --env-file=.env clients/with-module.ts
```

`clients/demo-account.ts` is a small stand-in for the WDK account (a viem account with the key of `BUYER_PRIVATE_KEY`). A real app passes its WDK account instead.

Tests: `npm test`, with Node 24 because the client tests run the `.ts` files directly. `clients/with-module.test.js` runs the client against the simulated seller and a fake RPC, and needs `npm ci` first. `seller-api/codec-compat.test.js` imports the buyer module source from `../wdk-protocol-x402-evm` (test only), so both repos must sit side by side with their dependencies installed.

### Variant: paying from a Safe

`clients/with-safe.ts` is a variant of the client with the module: it pays from a deployed 1-of-1 Safe, with the Safe's own address and USDC balance. Only the account changes: the Safe account of `@tetherto/wdk-wallet-evm-erc-4337` (`1.0.0-beta.30`), whose `signTypedData` has the owner sign for the Safe (ERC-1271). USDC checks that signature with the Safe's `isValidSignature` when it settles, and so does `@x402/evm` 2.33.0 when it verifies; the hosted facilitator settled it on Base Sepolia (see [Evidence](docs/evidence.md)). Same rules, same output and same three attempts, with its own budget id and store. The owner needs no USDC and no ETH, and no bundler is configured: signing does not use it.

```bash
npm run install:forks   # also installs @tetherto/wdk-wallet-evm-erc-4337
# the seller running, and in .env: SAFE_OWNER_SEED_PHRASE, SAFE_ADDRESS (optional), RPC_URL, SELLER_URL, PAY_TO
STORE_PATH=./data/with-safe.sqlite node --env-file=.env clients/with-safe.ts
```

The client prints `buyer Safe: 0x...` to stderr: send that Safe Base Sepolia USDC (at least 0.04 for the two payments). Without `SAFE_ADDRESS` it uses the Safe that WDK predicts for the owner, which must already be deployed. If `.env` sets `STORE_PATH` for another client, pass this one on the command line as above.

`clients/with-safe.test.js` runs it against the simulated seller and a fake RPC. It needs `npm run install:forks` first and does not need funds.

## Client on WDK Core

`clients/with-wdk-native.ts` pays with a real WDK account: it creates `new WDK(seed)`, registers the EVM wallet, gets the account with `wdk.getAccount`, registers `X402ProtocolEvm` on it and creates the client with `createNativeAuthorizer`. The app still calls `client.fetch(url, { paymentId })`. Same rules, same output and same three attempts as `with-module.ts`, with its own budget id and store.

It needs the forks installed from tarballs, because Core with `getX402Protocol` is not published yet:

```bash
npm ci
npm run install:forks   # npm pack of ../wdk, ../wdk-wallet and ../wdk-policies into .pack/, plus @tetherto/wdk-wallet-evm and @tetherto/wdk-wallet-evm-erc-4337 from npm, in one npm install --no-save
npm ls @tetherto/wdk-wallet --all   # one copy only, deduped under the other packages
```

Run it again after a change in any of them, and after every `npm ci` or `npm install`, which remove them.

```bash
# the seller running, and in .env: BUYER_SEED_PHRASE, RPC_URL, SELLER_URL, PAY_TO
node --env-file=.env clients/with-wdk-native.ts
```

The seed phrase comes only from `BUYER_SEED_PHRASE`; use a throwaway test one. A new seed is a new account, with no USDC. The client prints `buyer address: 0x...` to stderr (stdout keeps the format above): send it Base Sepolia USDC (at least 0.04 for the two payments) and run it again. If `.env` sets `STORE_PATH` for another client, change it or remove it for this one.

`clients/with-wdk-native.test.js` runs it against the simulated seller and a fake RPC. It needs `npm run install:forks` first and does not need funds.

### Variant: a Safe on Core, with policies

`clients/with-safe-native.ts` is a variant of the client on Core: the account is the Safe of `@tetherto/wdk-wallet-evm-erc-4337`, registered on Core, and `WdkPolicies` governs it. Its policy allows `authorizePayment` only for the seller's origin up to 0.02, and `signTypedData` only for a USDC `TransferWithAuthorization` (its exact `types` and EIP-712 domain) to `PAY_TO` up to 0.02, valid for at most 300 seconds. Anything else is denied before the owner signs. Same rules, same output and same three attempts, with its own budget id and store.

```bash
npm run install:forks
# the seller running, and in .env: SAFE_OWNER_SEED_PHRASE, SAFE_ADDRESS (optional), RPC_URL, SELLER_URL, PAY_TO
STORE_PATH=./data/safe-native.sqlite node --env-file=.env clients/with-safe-native.ts
```

`clients/with-safe-native.test.js` runs it against the simulated seller and a fake RPC. `controlled-cases/native/safe.test.js` runs the Safe through the cases below (daily cap, a denied origin, a denied signature) and counts the calls that reach the owner's key: none for a blocked attempt.

## Client by hand

`clients/manual.ts` does the same as `with-module.ts` without the module. It reads the 402 with the x402 SDK, applies the rules (origin, recipient, 0.02 per payment, 0.05 per day), reserves in the SQLite store, signs with the account, sends the payment and records the result. It imports nothing from `wdk-protocol-x402-evm`, so it runs without the module.

```bash
# same .env as with-module.ts; Node 24 runs the .ts file directly
node --env-file=.env clients/manual.ts
```

Running it again with the same store prints what is stored, without paying or signing.

`clients/manual.test.js` runs it against the simulated seller and a fake RPC, and does not need the module. `npm run typecheck` does need it, because the account type of `clients/demo-account.ts` comes from the module package.

## Policy cases on WDK Core

`controlled-cases/native/` shows, with tests, the two policy evaluations of an x402 payment on Core (`authorizePayment` and `signTypedData`) and that without policies the limits of the module still apply. Each case uses the real Core, a `wdk-wallet-evm` account (or the Safe), `wdk-policies`, the SQLite store and the simulated seller, with a fake RPC and a throwaway seed. It needs `npm run install:forks` first and no funds:

```bash
npm run test:native
```

`setup.js` builds one case. A Core middleware wraps `signTypedData` of the raw account **before** `WdkPolicies.attach`, so the signature counter sits under the policies and counts only what a policy let through. Every rejection is checked for three things: signatures, rows in the store and requests to the seller that carry a payment (the first request, which only asks for the price, is not one).

| Test | What it proves |
| --- | --- |
| `registration.test.js` | With accounts 0 and 1, each gets an `X402ProtocolEvm` bound to its own address (the signature is recovered to that address). A protocol that is not registered rejects with `PROTOCOL_UNAVAILABLE` before reserving anything. |
| `policies.test.js` | A policy denies by origin in `authorizePayment`: `POLICY_DENIED`, `PolicyViolationError` with `policyId` and `ruleName`, nothing reserved or signed. A policy allows `authorizePayment` and denies `signTypedData`: rejected before signing, reservation released, and a new `paymentId` pays. A policy with no rule for `authorizePayment` denies by default (`NO_APPLICABLE_RULE`). A `Permit` labelled `TransferWithAuthorization` is denied (`GOVERNED_BUT_UNMATCHED`) before the key is called, and an honest payment still settles. With both operations allowed the payment goes through and the counter reads 1. |
| `without-policies.test.js` | With no policies, the third payment is `DAILY_BUDGET_EXCEEDED` and an origin outside the list is `ORIGIN_NOT_ALLOWED`, both with 0 signatures. |
| `safe.test.js` | The same with the deployed 1-of-1 Safe: the authorization is from the Safe, and the daily cap, a price above `maxPerPayment`, an unfunded Safe, a denied origin and a denied signature all end with zero calls to the owner's signer. |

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

## Scope and known limits

<table>
  <tr>
    <td valign="top"><strong>Tested asset</strong></td>
    <td>The seller and <code>manual.ts</code> are fixed to USDC on Base Sepolia. <code>with-module.ts</code> and <code>with-wdk-native.ts</code> use the module's default catalog, which contains only that entry. End-to-end testing covered USDC on Base Sepolia; USD₮0 was <strong>not</strong> tested.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Forks not published</strong></td>
    <td><code>with-wdk-native.ts</code> and the native cases need the three forks installed from tarballs with <code>npm run install:forks</code>.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Bare</strong></td>
    <td>Only <code>native-smoke.js</code> runs on Bare. <code>createX402Client</code>, and with it the three clients, does not yet: Bare's <code>URL</code> has no <code>searchParams.sort</code> (and no <code>origin</code> before Bare 1.40), which the client uses. A fix of about six lines was measured and is not applied here.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Public RPC</strong></td>
    <td>With Base Sepolia's public RPC, one run with a freshly funded account returned <code>NO_FUNDED_NETWORK</code>; the next one worked. The cause was not determined.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Reconciling with the public RPC</strong></td>
    <td><code>https://sepolia.base.org</code>, the <code>RPC_URL</code> of <code>.env.example</code>, answers <code>eth_getLogs</code> only for ranges of up to 200 blocks. The module searches in pages of 200 (<code>logPageBlocks</code>), so with its defaults <code>reconcile</code> works with that RPC for payments of the last 50,000 blocks (<code>lookbackBlocks</code>, about a day on Base). A <code>pending</code> payment whose authorization was used before that stays <code>pending</code>, with its budget reserved, until it is reconciled with a larger <code>lookbackBlocks</code> or closed in the store after checking the transaction. One that expired unused is still released.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Accounts</strong></td>
    <td>Tested: plain key accounts (EOAs), that is the <code>viem</code> private-key account of <code>manual.ts</code> and <code>with-module.ts</code> and the <code>wdk-wallet-evm</code> seed account of <code>with-wdk-native.ts</code>, and a deployed 1-of-1 Safe through <code>wdk-wallet-evm-erc-4337</code> in <code>with-safe.ts</code>. Not tested: Safes that are not deployed (their signatures are ERC-6492), Safes with more than one owner, and other smart accounts.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Policies and middlewares</strong></td>
    <td>A middleware registered before <code>WdkPolicies.attach</code> that returns a new account skips both policies. The counter in <code>controlled-cases/native/setup.js</code> modifies the account in place, so the policies still apply.</td>
  </tr>
</table>

## The repositories

The demo exercises the whole proposal, which is made of five repositories. The first two are new; the other three are forks of Tether's repositories with small, additive changes.

| Repo | Purpose | Change vs. upstream |
|---|---|---|
| [`wdk-protocol-x402-evm`](https://github.com/SpaceUY/wdk-protocol-x402-evm) | Buyer module: HTTP client, x402 codec, asset catalog, network selection, authorization, store contract, reconciliation, events, `./native` entry | New repo |
| [`wdk-x402-demo`](https://github.com/SpaceUY/wdk-x402-demo) | `GET /report` seller, SQLite store, five clients (`manual.ts`, `with-module.ts`, `with-wdk-native.ts` and two Safe variants), native controlled cases, fork installation from tarballs | New repo |
| [`wdk-wallet`](https://github.com/SpaceUY/wdk-wallet) (fork of [`tetherto/wdk-wallet`](https://github.com/tetherto/wdk-wallet)) | Base class `X402Protocol` with `authorizePayment(request)` | +396 lines in 5 files. Changes nothing existing |
| [`wdk`](https://github.com/SpaceUY/wdk) (fork of [`tetherto/wdk`](https://github.com/tetherto/wdk)) | Core: the `x402` category, per-account and global registration, `getX402Protocol(label)` | +291/−9 in 4 files. Other categories are unchanged |
| [`wdk-policies`](https://github.com/SpaceUY/wdk-policies) (fork of [`tetherto/wdk-policies`](https://github.com/tetherto/wdk-policies)) | Governs `authorizePayment` and `signTypedData` on the governed account | +313/−20 in 7 files |

## Team

<p>
  Built by <strong>SpaceDev</strong>. This is not an official Tether project.
</p>
