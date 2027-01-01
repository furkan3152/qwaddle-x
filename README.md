# Qwaddle

English · [中文](README.zh.md)

**NFTs that a stolen wallet key can't move.** A launchpad and marketplace on X Layer where every collection starts, trades and earns under post-quantum signatures that X Layer itself checks.

[![ci](https://github.com/furkan3152/qwaddle-x/actions/workflows/ci.yml/badge.svg)](https://github.com/furkan3152/qwaddle-x/actions/workflows/ci.yml) ![X Layer](https://img.shields.io/badge/X%20Layer-testnet%201952-1f6feb) [![MIT](https://img.shields.io/badge/licence-MIT-2ea043)](LICENSE)

> **Status, 1 January 2027:** live on X Layer testnet, where a script walked the flows below in a real browser. Two parts take a day or more, and have run only on a local chain so far: hatching a chick and finishing a recovery. The account code is checked against X Layer mainnet on every push. Mainnet deployment is next.

[For judges](JUDGES.md) · [Verify in two minutes](#verify-in-two-minutes) · [On chain](#on-chain) · [Known limits](#known-limits)

![Qwaddle on X Layer](docs/home.png)

## Try to steal it

One private key, published on the site. Two identical penguins: one in that key's ordinary wallet, one in the Nest the same wallet opened.

Press one button and the key is used on both. The [first penguin](contracts/src/Twin.sol) is stolen, every time. The [second](contracts/src/Heist.sol) stays. Then try a quantum key of your own, or a real signature copied from the chain. Every attempt is a real transaction, no wallet needed, and the contracts keep the score.

![One leaked key, two penguins: one stolen, one not](docs/heist.png)

## What it does

1. **Open a Nest.** A fingerprint or a password makes an ML-DSA-65 key on your device. The Nest is an account with no ordinary key at all. No wallet, no seed phrase, no OKB.
2. **Mint into it.** Collections mint only to quantum-safe accounts, and only after X Layer has checked the signature.
3. **Trade from it.** Search, trending collections, filters by price, trait and quantum history, rarity ranks and one-click buying, all read straight from X Layer. An NFT stays in the Nest while it is listed. A buyer can pay from any wallet; the NFT lands in the buyer's own Nest.
4. **Launch your own.** Drop in finished images with a CSV of traits, mix pixel layers, or point at a folder on IPFS. Choose who goes first: a pasted list, the holders of another collection, or everyone with X Layer's PQSBT. Images and pixel art are stored whole on X Layer.
5. **Come back.** A Genesis penguin that stays in its Nest for a day, still Unbroken, brings its holder a free chick. The list is worked out from the chain, by [code](server/hatch.ts) whose key can hand out chicks and nothing else. PQSBT holders can take one straight away.
6. **Lose the key and keep the Nest.** A recovery code starts a two-day wait, then gives the Nest a new key. We pay that gas too. The old device shows an alarm and can stop it.

![A collection on Qwaddle](docs/collection.png)

Two things you will not find on another marketplace:

- **Quantum history.** Each NFT records who could ever move it. *Unbroken*: only Nests, whose code can never change. *Trusted*: X Layer's own post-quantum accounts too, whose owner could replace their code. *Broken*: something an ordinary key controls. It only gets worse, never better, so it means something only if it starts at the mint. That is why the mint enforces it.
- **Birth signature.** The ML-DSA-65 signature that minted an NFT stays public. Its page lets you ask X Layer to check it again, then change one bit and watch it fail.

## Post-quantum integration

Many apps add a second signature on top of a wallet. A Nest has no wallet key underneath: X Layer's check is the only door.

| Piece of X Layer | What Qwaddle does with it |
| --- | --- |
| ML-DSA-65 precompile `0x786C…0100` | Authorises everything a Nest does: mint, list, buy, send, launch. [`XLayerPQ.sol`](contracts/src/pq/XLayerPQ.sol), [`Nest.sol`](contracts/src/pq/Nest.sol) |
| SLH-DSA-SHA2-128s precompile `0x786C…0101` | The recovery key. It can only replace a lost main key, after two days in which the owner can stop it. Different mathematics, so one break does not open both |
| OKX's official post-quantum accounts | Recognised in the chain's own register, with their validators checked. They mint, hold, launch and sell here without a Nest. [`XLayerAccounts.sol`](contracts/src/pq/XLayerAccounts.sol) |
| `EoaPolicy` | A wallet that switched its old key off is accepted like those accounts, for as long as the key stays off |
| PQSBT | Holders get their own door to a mint, one place per badge. Any creator can switch it on; Chicks start with it open |
| OKX Wallet's post-quantum upgrade | The Check page tells a visitor what one stolen key could do to their wallet today, and where to upgrade it |
| [`okx/xlayer-sdk`](https://github.com/okx/xlayer-sdk) | Keys, signatures and input checks: [`packages/nest`](packages/nest/src/index.ts) |

A sale is authorised by the seller's signed listing. The buyer's payment is ordinary unless it comes from a Nest. Also ordinary: the wallet that pays gas (it can only pay or refuse), mint passes, X Layer's sequencer and bridge, and this website's HTTPS.

**Without the precompiles nothing here works.** There is no fallback key, no owner, no admin and no upgrade.

### Use the check in your own contract

The same question is open to any contract on X Layer: does only a post-quantum key control this account right now?

```solidity
interface IQwaddle { function isQuantumSafe(address who) external view returns (bool); }

require(IQwaddle(hub).isQuantumSafe(msg.sender), "ordinary key");
```

It answers for Nests, OKX's accounts and upgraded wallets. Ask each time: an OKX account or a wallet can change.

## Verify in two minutes

Node 22 and nothing else: no wallet, no key, no OKB.

```bash
git clone https://github.com/furkan3152/qwaddle-x && cd qwaddle-x && npm install
npm run proof
```

It runs our real account code against X Layer **mainnet's** real precompiles and account register:

```
ok    refused   an ordinary wallet signature (the Nest has no use for ECDSA)
ok    refused   the owner's signature with one bit changed
ok    accepted  the owner's ML-DSA-65 signature  (48196 gas)
ok    accepted  the SLH-DSA recovery key, starting a recovery  (106148 gas)
ok    yes       an official X Layer post-quantum account
```

The other five lines are in [JUDGES.md](JUDGES.md). The same command runs in CI on every push.

## Who it is for, and who pays

- **Token communities** have thousands of holders and nothing for them to do between price moves. A creator pastes the holder list, drops in art and has a collection in minutes.
- **Collectors who hold for years**, for whom one stolen key or a future quantum computer costs the most.
- **Creators pay 2.5% of a paid mint. Sellers pay 1% of a sale.** Creators keep up to 10% of resales. Free mints are free. The [contract](contracts/src/Qwaddle.sol) takes the fee and sends it to a Nest; nobody can raise it.
- **An example, not a result:** 1,000 mints at 0.05 OKB bring the creator 48.75 OKB and Qwaddle 1.25.
- **It can run for a long time on little.** A newcomer's first mint costs us about 0.00001 OKB of gas, measured on testnet, so 1,000 newcomers cost about 0.01 OKB. The fee on one mint sold at 0.01 OKB covers about 25 of them. If our server stops, any wallet can send the same signed action.

## Built during the event

All contracts, accounts, the site and the gas server in this repository were written for X Layer during the event.

| | Before | Built for X Layer |
| --- | --- | --- |
| Accounts | A shared vault with one-time LMS signatures, checked by a contract, plus the wallet as co-signer | Nests: ML-DSA-65 and SLH-DSA, checked by X Layer; OKX's accounts and upgraded wallets recognised |
| Starting | A wallet and gas | A passkey or password, gas paid for you |
| Launching | Pixel layers | Finished images, pixel layers or IPFS, holder lists, two prices, changeable terms |
| New ideas | | Quantum history, birth signature, the heist, wallet check, chicks |
| Kept | | Penguin art, visual style, the on-chain pixel format |

An earlier Qwaddle ran on Robinhood Chain. Its Genesis mint was cancelled on 18 December 2026 and refunded.

## On chain

**X Layer testnet, chain 1952.** Mainnet comes next; the site and this table will then point there. Every source is published and matches the code on chain exactly: [Sourcify](https://repo.sourcify.dev/1952/0x3aa131e91851f97c36548143caee5df5c3284bf5).

| Contract | Address |
| --- | --- |
| Hub `Qwaddle` | [`0x3aa1…4bf5`](https://web3.okx.com/explorer/xlayer-test/address/0x3aa131e91851f97c36548143caee5df5c3284bf5) |
| `NestFactory` | [`0xe42a…ca22`](https://web3.okx.com/explorer/xlayer-test/address/0xe42a9418d35f8c004ffe0a0f98411e097698ca22) |
| `Market` | [`0xeB46…E002`](https://web3.okx.com/explorer/xlayer-test/address/0xeB4624B495ed0dadB2D73F8B23B983E61E2AE002) |
| Genesis `Collection` | [`0xFAa0…1FDb`](https://web3.okx.com/explorer/xlayer-test/address/0xFAa07b7182867f32bDb3f117361a6eB286471FDb) |
| Chicks `Collection` | [`0x2c43…7d41`](https://web3.okx.com/explorer/xlayer-test/address/0x2c43098f919a14035f0a4012B7f940b9EC617d41) |
| `Heist` | [`0x25d6…fdf9`](https://web3.okx.com/explorer/xlayer-test/address/0x25d6e31f85ae497e1403ef2dae4c62d7fa41fdf9) |
| `Twin` | [`0xaa10…18fc`](https://web3.okx.com/explorer/xlayer-test/address/0xaa103d8f243fef4117b6af4a7eee022dfd5718fc) |

| What happened | Transaction |
| --- | --- |
| A new Nest opens and mints, authorised by ML-DSA-65 | [`0x9261d6…`](https://web3.okx.com/explorer/xlayer-test/tx/0x9261d6993c319be7185e7eecaff48284986ce3a5dae8e03194dda8a0879a4d37) |
| It lists the NFT | [`0x43a765…`](https://web3.okx.com/explorer/xlayer-test/tx/0x43a765daa513092399c6759594b5abe4aac061b116299797b8d40943bc4b4a71) |
| An ordinary wallet pays; the NFT lands in the buyer's new Nest | [`0x43e118…`](https://web3.okx.com/explorer/xlayer-test/tx/0x43e118832b68f4ac0f34081ca89075fb583965a706b59a07a75bf714e31e0e0f) |
| It is sent to an ordinary wallet and becomes Broken | [`0xcfac54…`](https://web3.okx.com/explorer/xlayer-test/tx/0xcfac54da7e60f5f363084ba22c87c87a4d950fa26e219fa3fd12ef699fa2b897) |
| The leaked key takes the penguin in its ordinary wallet | [`0xd478dc…`](https://web3.okx.com/explorer/xlayer-test/tx/0xd478dcae618a5579d4fb4d58cabeaebbd9db8be78c36b49af6310327fbc81bee) |
| The same key on the penguin in the Nest: refused | [`0xa5d7d0…`](https://web3.okx.com/explorer/xlayer-test/tx/0xa5d7d0d1c7022c48e20b649384ec8c8f226780b3820152dafc4eee40871ef123) |
| A theft with another ML-DSA key: refused | [`0x050938…`](https://web3.okx.com/explorer/xlayer-test/tx/0x050938943960ba3024d1375e55d3db8649f650a3c619945a4709c54d99556d74) |
| A theft with a copied real signature: refused | [`0x1c21da…`](https://web3.okx.com/explorer/xlayer-test/tx/0x1c21da4f690a8e3c6561bbd173f3988a4e178e274bef6c14837362a86d5d19a1) |
| A Nest creates a collection of finished images | [`0x0fbc80…`](https://web3.okx.com/explorer/xlayer-test/tx/0x0fbc8014e951d180ca1eff023094896babbcfa330d6c46a43741c9bbefe1e881) |
| The SLH-DSA recovery key starts a recovery | [`0x2110e5…`](https://web3.okx.com/explorer/xlayer-test/tx/0x2110e5fd5f4b36b8962557fb15147e6d8eb6a3cb619881f44661e34b8ce778ee) |

These are our own test run, not users. X Layer's register of post-quantum accounts and PQSBT exist only on mainnet, so on testnet those two doors stay closed.

## Run it yourself

| Check | Command |
| --- | --- |
| 76 contract tests: accounts, market, art, fixed review findings | `npm test -w contracts` |
| 9 gas server tests | `npm test -w server` |
| 3 fixed answers for keys and digests | `npm test -w packages/nest` |
| 10 questions to X Layer mainnet | `npm run proof` |
| The whole product in a real browser | `node app/e2e/flow.mjs` |
| What other people did, [our own accounts](contracts/our-accounts.json) left out | `npm run usage -- testnet`, or **Numbers** at the foot of the site |
| Source code against the chain | `npm run verify -- testnet` |

```bash
npm run chain                 # a local X Layer stand-in: real signatures, checked with the SDK
npm run deploy -w contracts -- local
VITE_CHAIN_ID=31337 npm run dev
```

```
contracts/   Solidity, tests, deployment, the live proof
packages/    @qwaddle/nest: keys, digests, signatures
app/         the site (React, viem)
server/      pays gas for signed Nest actions, reveals art, lists new chick holders; holds no user's key
```

## Known limits

- **Not audited by a third party.** Keep only what you can afford to lose.
- A stolen device with an unlocked Nest is still a stolen device.
- A passkey belongs to this web address. The recovery code works anywhere.
- We know OKX's accounts by their register and validators as they are today. An account that adds a newer validator counts as ordinary here. Their owner can also replace their code, which no contract can see; that is what *Trusted* says.
- `EoaPolicy` belongs to X Layer, which can upgrade it, and a wallet can switch its old key back on. Its NFTs then show as Broken, and anyone can make that permanent with `report`. Off and on again between two looks goes unseen; a Nest has no such switch.
- IPFS art is only as permanent as whoever keeps the files. The site says so on those collections.

## Team

Furkan Akdoğan, solo: design, contracts, site. [GitHub](https://github.com/furkan3152) · [X](https://x.com/AkdoganCoin)

MIT. The copy of OKX's X Layer SDK in `vendor/` is MIT or Apache-2.0, [by OKX](vendor/xlayer-pqc/ORIGIN.md).
