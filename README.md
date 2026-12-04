# wdk-x402-demo

> Status: first draft. Folders only, nothing is implemented yet.

A demo for [`wdk-protocol-x402-evm`](../wdk-protocol-x402-evm). It installs the module from a tarball (`npm pack`), like any other app would.

## Folders

| Folder | What goes here |
| --- | --- |
| `seller-api/` | A small API that charges 0.02 test USDC for `GET /report`. |
| `sqlite-store/` | A store that keeps payments in SQLite, so they survive a restart. |
| `clients/` | `manual.ts` (all steps by hand) and `with-module.ts` (uses the module). Same rules, same results. |
| `controlled-cases/` | Cases we cannot easily make on a real network: a second network, parallel calls, a lost response. |

The plan and the owner of each folder are in the module repo: `docs/task-split.md`.
