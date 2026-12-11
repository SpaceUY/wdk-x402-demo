<p align="center">
  <img
    src="docs/assets/hero.svg"
    alt="WDK x402 · wdk-x402-demo · 6/6 verified on-chain, 0 double payments, 0 ETH for the buyer, 5x less code · built by SpaceDev"
    width="900"
  />
</p>

<p align="center">
  <strong>Six real x402 payments on Base Sepolia, all six verified on-chain, none needing ETH from the buyer. Nobody paid twice, and the third attempt of every client stopped before anything was signed.</strong>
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
  <sub>Node · SQLite with <code>node:sqlite</code> · <code>@x402/core</code> 2.33.0 · <code>viem</code> · module and forks installed from <code>pnpm pack</code> tarballs</sub>
</p>

<p align="center">
  <sub>Repositories: <a href="https://github.com/SpaceUY/wdk-protocol-x402-evm"><code>wdk-protocol-x402-evm</code></a> &nbsp;·&nbsp; <code>wdk-x402-demo</code> (this repo) &nbsp;·&nbsp; <a href="https://github.com/SpaceUY/wdk-wallet"><code>wdk-wallet</code></a> &nbsp;·&nbsp; <a href="https://github.com/SpaceUY/wdk"><code>wdk</code></a> &nbsp;·&nbsp; <a href="https://github.com/SpaceUY/wdk-policies"><code>wdk-policies</code></a></sub>
</p>

## What this is

<p>
  The demo for <a href="https://github.com/SpaceUY/wdk-protocol-x402-evm"><code>wdk-protocol-x402-evm</code></a>, the x402 buyer module for
  WDK wallets. It installs the module from a tarball (<code>pnpm pack</code>), like any other app would, and puts
  it to work against a real paid API: a seller that charges for <code>GET /report</code>, a SQLite spend store, and
  three clients that run the same scenario. One pays by hand, one uses the module, one uses the module inside
  WDK Core with a real WDK account.
</p>

<p>
  Everything below runs against the public x402 facilitator with test USDC. Cases that cannot be triggered on
  demand on a real network (a policy veto, a lost response, parallel calls) are covered by controlled cases.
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
      <code>manual.ts</code>, <code>with-module.ts</code> and <code>with-wdk-native.ts</code>. Same rules, same results.
    </td>
    <td width="25%" valign="top">
      <strong>Controlled cases</strong><br><br>
      <code>controlled-cases/</code><br><br>
      Policy cases on WDK Core in <code>native/</code>, and the Node/Bare smoke <code>native-smoke.js</code>.
    </td>
  </tr>
</table>

<p>
  <code>scripts/</code> installs the module and the forks from tarballs and checks that there is a single copy of
  the wallet. The plan and the owner of each folder are in the module repo: <code>docs/task-split.md</code>.
</p>

## Proof on Base Sepolia

<p align="center">
  <img
    src="docs/assets/evidence.svg"
    alt="Base Sepolia proof: 6 of 6 transactions verified on-chain, 0 double payments, 0 ETH needed by the buyer, 5x less code with the module (269 to 53 lines), and the third attempt of every client blocked before signing"
    width="900"
  />
</p>

<p>
  On 2026-12-11, <code>manual.ts</code>, <code>with-module.ts</code> and <code>with-wdk-native.ts</code> each made
  three calls to <code>GET /report</code> at 0.02 USDC with a daily cap of 0.05. Each one settled two payments and
  blocked the third with <code>DAILY_BUDGET_EXCEEDED</code> <strong>before signing</strong>. Run again with the same
  store, each printed the same lines and <code>signatures: 0</code>: nobody paid twice.
</p>

| Client | Payment | Transaction |
|---|---|---|
| `manual.ts` | `manual-1` | [0xd3a00d29…887aac57](https://sepolia.basescan.org/tx/0xd3a00d29b5af308801f49e360435698b3c44cdb3fe7d16c6b42b5018887aac57) |
| `manual.ts` | `manual-2` | [0x1b83db50…3d1d4404](https://sepolia.basescan.org/tx/0x1b83db50295bb65cbcc7cf6af30f6e6722f23a1edfccdc23254ca1a53d1d4404) |
| `with-module.ts` | `with-module-1` | [0xb6f882f7…48f6a162](https://sepolia.basescan.org/tx/0xb6f882f749f39ee09e28aa82f73e4557fdf7132e9b7e4603dbb6d25448f6a162) |
| `with-module.ts` | `with-module-2` | [0x32eea8e3…489618af](https://sepolia.basescan.org/tx/0x32eea8e37f48c7226d64b5b75a853cc55828ce88cc0ff95d38fb9915489618af) |
| `with-wdk-native.ts` | `with-wdk-native-1` | [0x9db9a6de…2725d270](https://sepolia.basescan.org/tx/0x9db9a6de13bfa507371bb05d974926ddd21246437f3d2a22f65f123f2725d270) |
| `with-wdk-native.ts` | `with-wdk-native-2` | [0x3397e257…91706ed0](https://sepolia.basescan.org/tx/0x3397e2573940539a8c1c6a7af2e3a00710f9f41bda589b8aaa76b02a91706ed0) |

All six transactions are on a public block explorer, and each one was checked: status success, a USDC transfer of 20000 units (0.02) from the buyer to `PAY_TO`, and an `AuthorizationUsed` event with the nonce kept in the store. The facilitator sent the transactions, not the buyer, so the buyer needs no ETH.

This is what a `with-module.ts` run printed (hashes shortened):

```
attempt 1 | with-module-1 | settled | 0.02 USDC tx=0xb6f882f7…48f6a162
attempt 2 | with-module-2 | settled | 0.02 USDC tx=0x32eea8e3…489618af
attempt 3 | with-module-3 | blocked | DAILY_BUDGET_EXCEEDED
signatures: 2
```

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>Money moves only when the rules allow it</strong><br><br>
      Origin, recipient, per-payment cap, validity and daily budget are checked before a signature exists. The
      blocked attempt left no signature and no spent budget behind.
    </td>
    <td width="33%" valign="top">
      <strong>A retry never pays twice</strong><br><br>
      The same <code>paymentId</code> and store return what was already recorded. Reruns of all three clients
      signed nothing.
    </td>
    <td width="33%" valign="top">
      <strong>Same call, three integrations</strong><br><br>
      By hand (269 lines), with the module (53) or on WDK Core (66): the app still calls
      <code>client.fetch(url, { paymentId })</code>.
    </td>
  </tr>
</table>

<p>
  Besides the real payments: 102 demo tests, 8 policy cases on WDK Core and a smoke test of the native protocol on
  Node 22, Node 24 and Bare (see <a href="#also-tested-in-a-controlled-setup">Also tested</a>). To repeat the
  Base Sepolia run, see <a href="#repeat-the-base-sepolia-run">Repeat the Base Sepolia run</a>.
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

## Seller API

`GET /report` costs 0.02 USDC (`20000` units) on Base Sepolia. Without payment it answers `402` with the offer. With a valid payment it answers `200` with the report and the receipt (`PAYMENT-RESPONSE` header and `receipt` in the body). It never answers with a redirect.

```bash
pnpm install --frozen-lockfile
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

## Install the module from a tarball

The demo consumes the module like a third party would: from the tarball of `pnpm pack`, never from its source. No `.tgz` is committed and `package.json` has no path of this machine.

```bash
pnpm install --frozen-lockfile
pnpm run install:module   # pnpm pack of ../wdk-protocol-x402-evm into .pack/ (ignored by git), then pnpm add without saving
```

Run it again after every change in the module. `pnpm install` removes the module, because it is not in `package.json`.

## Client with the module

`clients/with-module.ts` creates the client with a declarative config (networks, rules, budget, SQLite store, events) and runs the scenario above. Node 24 runs the `.ts` file directly, with no build. `pnpm run typecheck` checks it against the types of the installed package.

```bash
# the seller from the previous section running, and in .env: BUYER_PRIVATE_KEY, RPC_URL, SELLER_URL, PAY_TO
node --env-file=.env clients/with-module.ts
```

`clients/demo-account.ts` is a small stand-in for the WDK account (a viem account with the key of `BUYER_PRIVATE_KEY`). A real app passes its WDK account instead.

Tests: `pnpm test`, with Node 24 because the client tests run the `.ts` files directly. `clients/with-module.test.js` runs the client against the simulated seller and a fake RPC, and needs the module installed with `pnpm run install:module` first. `seller-api/codec-compat.test.js` imports the buyer module source from `../wdk-protocol-x402-evm` (test only), so both repos must sit side by side with their dependencies installed.

## Client on WDK Core

`clients/with-wdk-native.ts` pays with a real WDK account: it creates `new WDK(seed)`, registers the EVM wallet, gets the account with `wdk.getAccount`, registers `X402ProtocolEvm` on it and creates the client with `createNativeAuthorizer`. The app still calls `client.fetch(url, { paymentId })`. Same rules, same output and same three attempts as `with-module.ts`, with its own budget id and store.

It needs the forks and the module installed from tarballs, because Core with `getX402Protocol` is not published yet:

```bash
pnpm install --frozen-lockfile
pnpm run install:forks   # pnpm pack of ../wdk, ../wdk-wallet, ../wdk-policies and ../wdk-protocol-x402-evm into .pack/, plus @tetherto/wdk-wallet-evm from the registry, in one pnpm add without saving
pnpm run check:single-wallet   # one copy only
```

Run it again after a change in any of them. `install:forks` also installs the module, so `install:module` is not needed. Running either of them after the other removes what the first one installed.

```bash
# the seller running, and in .env: BUYER_SEED_PHRASE, RPC_URL, SELLER_URL, PAY_TO
node --env-file=.env clients/with-wdk-native.ts
```

The seed phrase comes only from `BUYER_SEED_PHRASE`; use a throwaway test one. A new seed is a new account, with no USDC. The client prints `buyer address: 0x...` to stderr (stdout keeps the format above): send it Base Sepolia USDC (at least 0.04 for the two payments) and run it again. If `.env` sets `STORE_PATH` for another client, change it or remove it for this one.

`clients/with-wdk-native.test.js` runs it against the simulated seller and a fake RPC. It needs `pnpm run install:forks` first and does not need funds.

## Client by hand

`clients/manual.ts` does the same as `with-module.ts` without the module. It reads the 402 with the x402 SDK, applies the rules (origin, recipient, 0.02 per payment, 0.05 per day), reserves in the SQLite store, signs with the account, sends the payment and records the result. It imports nothing from `wdk-protocol-x402-evm`, so it runs without `pnpm run install:module`.

```bash
# same .env as with-module.ts; Node 24 runs the .ts file directly
node --env-file=.env clients/manual.ts
```

Running it again with the same store prints what is stored, without paying or signing.

`clients/manual.test.js` runs it against the simulated seller and a fake RPC, and does not need the module. `pnpm run typecheck` does need it, because the account type of `clients/demo-account.ts` comes from the module package.

## Policy cases on WDK Core

`controlled-cases/native/` shows, with tests, the two policy evaluations of an x402 payment on Core (`authorizePayment` and `signTypedData`) and that without policies the limits of the module still apply. Each case uses the real Core, a `wdk-wallet-evm` account, `wdk-policies`, the SQLite store and the simulated seller, with a fake RPC and a throwaway seed. It needs `pnpm run install:forks` first and no funds:

```bash
pnpm run test:native
```

`setup.js` builds one case. A Core middleware wraps `signTypedData` of the raw account **before** `WdkPolicies.attach`, so the signature counter sits under the policies and counts only what a policy let through. Every rejection is checked for three things: signatures, rows in the store and requests to the seller that carry a payment (the first request, which only asks for the price, is not one).

| Test | What it proves |
| --- | --- |
| `registration.test.js` | With accounts 0 and 1, each gets an `X402ProtocolEvm` bound to its own address (the signature is recovered to that address). A protocol that is not registered rejects with `PROTOCOL_UNAVAILABLE` before reserving anything. |
| `policies.test.js` | A policy denies by origin in `authorizePayment`: `POLICY_DENIED`, `PolicyViolationError` with `policyId` and `ruleName`, nothing reserved or signed. A policy allows `authorizePayment` and denies `signTypedData`: rejected before signing, reservation released, and a new `paymentId` pays. A policy with no rule for `authorizePayment` denies by default (`NO_APPLICABLE_RULE`). With both operations allowed the payment goes through and the counter reads 1. |
| `without-policies.test.js` | With no policies, the third payment is `DAILY_BUDGET_EXCEEDED` and an origin outside the list is `ORIGIN_NOT_ALLOWED`, both with 0 signatures. |

## Forks: one wallet copy and the Node/Bare smoke

Core finds the `X402Protocol` base class with `instanceof`. If two copies of `@tetherto/wdk-wallet` are installed, `instanceof` fails without any error and the protocol is not found. After `pnpm run install:forks`:

```bash
pnpm run check:single-wallet   # fails, listing the copies, if @tetherto/wdk-wallet is installed more than once
```

`pnpm add` has no `--no-save`, so `install:forks` and `install:module` put `package.json` and `pnpm-lock.yaml` back after installing and keep no path of this machine. `@tetherto/wdk-wallet-evm` asks the registry for `@tetherto/wdk-wallet` `1.0.0-beta.28` exactly; npm merged that request with the fork tarball of the same version, pnpm does not, and there would be two copies. While it installs, `install:forks` adds a pnpm override to `pnpm-workspace.yaml` that sends every request to the fork tarball, and then restores the file. `verifyDepsBeforeRun: false` in that file keeps `pnpm run` from pruning the packages that were installed without saving. `check:single-wallet` is the guard: it reads `node_modules` and fails if more than one copy is reachable.

`controlled-cases/native-smoke.js` registers `X402ProtocolEvm`, the real protocol of the module, with `wdk.registerProtocol`, asks for it with `getX402Protocol` and calls `authorizePayment` twice: with a policy that allows it (1 signature) and with one that denies the signature (`rejected` with `POLICY_DENIED`, the policy error kept as the cause, 0 signatures and the reservation released). It also checks that `structuredClone` keeps a `bigint`, which `wdk-policies` relies on in every call. It uses no Node-only module, so it runs on both runtimes, with a throwaway seed and no network:

```bash
node controlled-cases/native-smoke.js     # Node 22.21 or newer, and Node 24
bare controlled-cases/native-smoke.js     # Bare for desktop
```

Install Bare outside this project (for example `pnpm add -g bare`, or in a folder of its own): `pnpm add bare` here would remove the forks. `scripts/check-single-wallet.test.js` runs the check against two small projects, one with a single wallet and one with a second copy.

## Also tested in a controlled setup

<p align="center">
  <img
    src="docs/assets/controlled-vs-testnet.svg"
    alt="What ran on Base Sepolia (real testnet) and what ran in a controlled setup (simulated seller or no network)"
    width="900"
  />
</p>

"Controlled" means a simulated seller and facilitator (`MODE=simulated`) or no network at all: no real chain and no money. Real payments run on Base Sepolia; policy rejections and concurrency or recovery cases run in a controlled setup, because they require triggering failures on demand.

**Controlled setup** (Node 22.23.5; the forks and the module installed from tarballs with `pnpm run install:forks`):

| What | Where it ran | How to repeat | Result |
| --- | --- | --- | --- |
| The three forks and the module, one copy of the wallet | local, from tarballs | `pnpm run check:single-wallet` | one copy: `@tetherto/wdk-wallet` 1.0.0-beta.28 |
| Policy cases on WDK Core (deny by origin, deny the signature, default-deny, not registered, no policies) | controlled, simulated seller | `pnpm run test:native` | 8 of 8 |
| `with-wdk-native.ts` against the simulated seller: two payments and a third blocked before signing; a second run with the same store signs nothing | controlled, simulated seller | `pnpm test` | 102 of 102 |
| `native-smoke.js` with the real `X402ProtocolEvm`: allowed payment signs once, a denied signature gives `POLICY_DENIED` with 0 signatures | Node 22.23.5, Node 24.22.3, Bare 1.39.0 | `node` / `bare controlled-cases/native-smoke.js` | OK on the three |
| Types and style | local | `pnpm run typecheck`, `pnpm run lint` | clean |

The native protocol and its policies run on Node and on Bare with the same `native-smoke.js`. The full HTTP client is covered in [Scope and known limits](#scope-and-known-limits).

## Repeat the Base Sepolia run

Setup of the run above: 2026-12-11, Node 22.23.5, seller in `MODE=public` with the `https://x402.org/facilitator` facilitator, test USDC from the Circle faucet, a new test wallet for each of the two buyer kinds.

Fund two new test wallets with Base Sepolia USDC and put `PAY_TO`, `BUYER_PRIVATE_KEY` and `BUYER_SEED_PHRASE` in `.env` (see `.env.example`), start `node --env-file=.env seller-api/index.js` and run each client with its own store, for example `STORE_PATH=./data/manual.sqlite node --env-file=.env clients/manual.ts`.

## Scope and known limits

<table>
  <tr>
    <td valign="top"><strong>Tested asset</strong></td>
    <td>The seller and <code>manual.ts</code> are fixed to USDC on Base Sepolia. <code>with-module.ts</code> and <code>with-wdk-native.ts</code> use the module's default catalog, which contains only that entry. End-to-end testing covered USDC on Base Sepolia; USD₮0 was <strong>not</strong> tested.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Forks not published</strong></td>
    <td><code>with-wdk-native.ts</code> and the native cases need the three forks installed from tarballs with <code>pnpm run install:forks</code>.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Bare</strong></td>
    <td>Only <code>native-smoke.js</code> runs on Bare. <code>createX402Client</code>, and with it the three clients, does not yet: Bare's <code>URL</code> has no <code>searchParams.sort</code> (and no <code>origin</code> before Bare 1.40), which the client uses. A fix of about six lines was measured and is not applied here.</td>
  </tr>
  <tr>
    <td valign="top"><strong>Public RPC</strong></td>
    <td>With Base Sepolia's public RPC, one run with a freshly funded account returned <code>NO_FUNDED_NETWORK</code>; the next one worked. The cause was not determined.</td>
  </tr>
</table>

## The repositories

The demo exercises the whole proposal, which is made of five repositories. The first two are new; the other three are forks of Tether's repositories with small, additive changes.

| Repo | Purpose | Change vs. upstream |
|---|---|---|
| [`wdk-protocol-x402-evm`](https://github.com/SpaceUY/wdk-protocol-x402-evm) | Buyer module: HTTP client, x402 codec, asset catalog, network selection, authorization, store contract, reconciliation, events, `./native` entry | New repo |
| [`wdk-x402-demo`](https://github.com/SpaceUY/wdk-x402-demo) | `GET /report` seller, SQLite store, `manual.ts`, `with-module.ts`, `with-wdk-native.ts`, native controlled cases, fork installation from tarballs | New repo |
| [`wdk-wallet`](https://github.com/SpaceUY/wdk-wallet) (fork of [`tetherto/wdk-wallet`](https://github.com/tetherto/wdk-wallet)) | Base class `X402Protocol` with `authorizePayment(request)` | +396 lines in 5 files. Changes nothing existing |
| [`wdk`](https://github.com/SpaceUY/wdk) (fork of [`tetherto/wdk`](https://github.com/tetherto/wdk)) | Core: the `x402` category, per-account and global registration, `getX402Protocol(label)` | +291/−9 in 4 files. Other categories are unchanged |
| [`wdk-policies`](https://github.com/SpaceUY/wdk-policies) (fork of [`tetherto/wdk-policies`](https://github.com/tetherto/wdk-policies)) | Governs `authorizePayment` and `signTypedData` on the governed account | +313/−20 in 7 files |

## Team

<p>
  Built by <strong>SpaceDev</strong>. Testnet and test wallets only (Base Sepolia): never put a real key in
  <code>.env</code>. This is not an official Tether project.
</p>
