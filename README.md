# wdk-x402-demo

> Status: first draft. Only `seller-api/` is implemented so far.

A demo for [`wdk-protocol-x402-evm`](../wdk-protocol-x402-evm). It installs the module from a tarball (`npm pack`), like any other app would.

## Folders

| Folder | What goes here |
| --- | --- |
| `seller-api/` | A small API that charges 0.02 test USDC for `GET /report`. |
| `sqlite-store/` | A store that keeps payments in SQLite, so they survive a restart. |
| `clients/` | `manual.ts` (all steps by hand) and `with-module.ts` (uses the module). Same rules, same results. |
| `controlled-cases/` | Cases we cannot easily make on a real network: a second network, parallel calls, a lost response. |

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

## Client by hand

`clients/manual.ts` does the same as `with-module.ts` without the module. It reads the 402 with the x402 SDK, applies the rules (origin, recipient, 0.02 per payment, 0.05 per day), reserves in the SQLite store, signs with the account, sends the payment and records the result. It imports nothing from `wdk-protocol-x402-evm`, so it runs without `npm run install:module`. It uses its own `budgetId` (`manual`) and its own store file (`STORE_PATH`, default `./data/manual.sqlite`). It prints the format described above, with the `paymentId`s `manual-1` to `-3`.

```bash
# same .env as with-module.ts; Node 24 runs the .ts file directly
node --env-file=.env clients/manual.ts
```

Running it again with the same store prints what is stored, without paying or signing.

`clients/manual.test.js` runs it against the simulated seller and a fake RPC, and does not need the module. `npm run typecheck` does need it, because the account type of `clients/demo-account.ts` comes from the module package.
