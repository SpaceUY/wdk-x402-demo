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

Tests: `npm test`. `seller-api/codec-compat.test.js` imports the buyer module source from `../wdk-protocol-x402-evm` (test only), so both repos must sit side by side with their dependencies installed.
