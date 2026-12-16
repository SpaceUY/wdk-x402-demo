# Evidence

What was run to check the demo, and how to repeat it. The [README](../README.md) shows what the demo does; this page shows what was verified.

## Base Sepolia

<p align="center">
  <img
    src="assets/evidence.svg"
    alt="Base Sepolia proof: 6 of 6 transactions verified on-chain, 0 double payments, 0 ETH needed by the buyer, 5x less code with the module (269 to 53 lines), and the third attempt of every client blocked before signing"
    width="900"
  />
</p>

On 2026-12-11, `manual.ts`, `with-module.ts` and `with-wdk-native.ts` each made three calls to `GET /report` at 0.02 USDC with a daily cap of 0.05. Each one settled two payments and blocked the third with `DAILY_BUDGET_EXCEEDED` **before signing**. Run again with the same store, each printed the same lines and `signatures: 0`: nothing was signed again.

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

### A Safe pays

On 2026-12-15, `with-safe.ts` made the same three calls from a deployed 1-of-1 Safe (`0xc6A1C9A8E2DC4d2449EcFA9Ee06AbF398AA4dDab`, Safe 1.4.1) with the same facilitator. It settled two payments and blocked the third with `DAILY_BUDGET_EXCEEDED` before signing: the owner's signer was called twice in total.

| Client | Payment | Transaction |
|---|---|---|
| `with-safe.ts` | `with-safe-1` | [0x0936f7c9…fe40e3bf](https://sepolia.basescan.org/tx/0x0936f7c9035a2d57951fe16fbe9304a4c3024e806e123730fe03af9dfe40e3bf) |
| `with-safe.ts` | `with-safe-2` | [0xef264f0c…0f69de8](https://sepolia.basescan.org/tx/0xef264f0c2938155d39fc4f7aeefa7bcfd5b8559ac70cfe4479704e0120f69de8) |

Both transactions: status success, sent by the facilitator to USDC with `transferWithAuthorization` (the `v,r,s` overload), a USDC `Transfer` of 20000 units from the Safe to `PAY_TO`, and an `AuthorizationUsed` event whose authorizer is the Safe, with the nonce kept in the store. Run again with the same store, it printed the same lines and `signatures: 0`.

How the signer calls were counted: the public run used a temporary copy of `with-safe.ts`, with the same config and store, that wrapped `SeedSignerEvm.prototype.signTypedData` of `@tetherto/wdk-wallet-evm/signers` (the owner's key, below the Safe account) with a counter and printed it after each attempt. The count was 1 after the first attempt, 2 after the second and still 2 after the third. The copy also stopped the run if an attempt did not settle, so that no new payment was signed while another one was uncertain; it was not needed. `signatures: 2` in the output is the module's `signed` event, which is emitted after the signer returns.

### A Safe pays on Core, with policies

On 2026-12-15, `with-safe-native.ts` made the same three calls from the same Safe, registered on WDK Core and governed by `WdkPolicies`, with its own budget (`safe-native`) and store. It settled two payments and blocked the third with `DAILY_BUDGET_EXCEEDED` before the owner's signer was called.

| Client | Payment | Transaction |
|---|---|---|
| `with-safe-native.ts` | `with-safe-native-1` | [0xaef4fbb4…fd26751c](https://sepolia.basescan.org/tx/0xaef4fbb42076f419cec1acf449cab6a0e1007ae8b11e60d644ddc754fd26751c) |
| `with-safe-native.ts` | `with-safe-native-2` | [0x03bddc90…1ae293e5](https://sepolia.basescan.org/tx/0x03bddc90a4b9cf969a6634b894a01e52a25c4c9e1f0644363966abe21ae293e5) |

Both transactions: status success, sent by the facilitator to USDC with `transferWithAuthorization` (the `v,r,s` overload), a USDC `Transfer` of 20000 units from the Safe to `PAY_TO`, and an `AuthorizationUsed` event whose authorizer is the Safe, with the nonce kept in the store. Run again with the same store, it printed the same lines and `signatures: 0`.

How it was measured: as in the Safe run above, the public run used a temporary copy of `with-safe-native.ts`, with the same config and store, that wrapped `SeedSignerEvm.prototype.signTypedData` (the owner's key, below the Safe account and the policies) with a counter, printed it after each attempt, and stopped if an attempt did not settle. Before paying, the copy checked that the `safe-native` budget had no entries and that the account from Core is governed: a `signTypedData` to another recipient and an `authorizePayment` from another origin were both denied with `PolicyViolationError` (`GOVERNED_BUT_UNMATCHED`) and the counter stayed at 0. Output of the run (hashes shortened):

```
preflight | store ./data/safe-native.sqlite | safe-native entries: 0
preflight | signTypedData to another recipient | denied: <unknown> / GOVERNED_BUT_UNMATCHED | owner signer calls: 0
preflight | authorizePayment from another origin | denied: <unknown> / GOVERNED_BUT_UNMATCHED | owner signer calls: 0
attempt 1 | with-safe-native-1 | settled | 0.02 USDC tx=0xaef4fbb4…fd26751c | owner signer calls so far: 1
attempt 2 | with-safe-native-2 | settled | 0.02 USDC tx=0x03bddc90…1ae293e5 | owner signer calls so far: 2
attempt 3 | with-safe-native-3 | blocked | DAILY_BUDGET_EXCEEDED | owner signer calls so far: 2
signatures: 2
```

Policy vetoes were checked with zero calls to the owner's signer in two places: in the preflight of this public run (the two denied operations above, against the real Safe and policies) and in the controlled cases of `controlled-cases/native/safe.test.js`, which use the same counter for a denied origin (`authorizePayment`) and a denied signature (`signTypedData`). No real payment was used to provoke a veto.

### Repeat the Base Sepolia run

Setup of the run above: 2026-12-11, Node 22.23.5, seller in `MODE=public` with the `https://x402.org/facilitator` facilitator, test USDC from the Circle faucet, a new test wallet for each of the two buyer kinds.

Fund two new test wallets with Base Sepolia USDC and put `PAY_TO`, `BUYER_PRIVATE_KEY` and `BUYER_SEED_PHRASE` in `.env` (see `.env.example`), start `node --env-file=.env seller-api/index.js` and run each client with its own store, for example `STORE_PATH=./data/manual.sqlite node --env-file=.env clients/manual.ts`.

## Controlled setup

<p align="center">
  <img
    src="assets/controlled-vs-testnet.svg"
    alt="What ran on Base Sepolia (real testnet) and what ran in a controlled setup (simulated seller or no network)"
    width="900"
  />
</p>

"Controlled" means a simulated seller and facilitator (`MODE=simulated`) or no network at all: no real chain and no money. Real payments run on Base Sepolia; policy rejections and concurrency or recovery cases run in a controlled setup, because they require triggering failures on demand.

Node 22.23.5; the forks and the module installed from tarballs with `npm run install:forks`. Since `0.2.0` the module comes from npm (`npm ci`) and `install:forks` packs only the forks; the results below were recorded before that change.

The counts in the table are those of that run. `npm test` there ("100 of 100") covers every suite of the demo, not only `with-wdk-native.ts`, and the demo has more tests since (the Safe cases).

| What | Where it ran | How to repeat | Result |
| --- | --- | --- | --- |
| The three forks and the module, one copy of the wallet | local, from tarballs | `npm run check:single-wallet` | one copy: `@tetherto/wdk-wallet` 1.0.0-beta.28 |
| Policy cases on WDK Core (deny by origin, deny the signature, default-deny, not registered, no policies) | controlled, simulated seller | `npm run test:native` | 8 of 8 |
| `with-wdk-native.ts` against the simulated seller: two payments and a third blocked before signing; a second run with the same store signs nothing | controlled, simulated seller | `npm test` | 100 of 100 |
| `native-smoke.js` with the real `X402ProtocolEvm`: allowed payment signs once, a denied signature gives `POLICY_DENIED` with 0 signatures | Node 22.23.5, Node 24.22.3, Bare 1.39.0 | `node` / `bare controlled-cases/native-smoke.js` | OK on the three |
| Types and style | local | `npm run typecheck`, `npm run lint` | clean |

The native protocol and its policies run on Node and on Bare with the same `native-smoke.js`. The full HTTP client is covered in [Scope and known limits](../README.md#scope-and-known-limits).
