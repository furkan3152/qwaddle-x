# Qwaddle

English · [中文](README.zh.md)

**NFTs that a stolen wallet key can't move.** A launchpad and marketplace on X Layer where every collection starts, trades and earns under post-quantum signatures that X Layer itself checks.

[![ci](https://github.com/furkan3152/qwaddle-x/actions/workflows/ci.yml/badge.svg)](https://github.com/furkan3152/qwaddle-x/actions/workflows/ci.yml) ![X Layer](https://img.shields.io/badge/X%20Layer-mainnet%20196-1f6feb) [![MIT](https://img.shields.io/badge/licence-MIT-2ea043)](LICENSE)

> **Live on X Layer mainnet since 2 January 2027: [qwaddle.app](https://qwaddle.app).** Genesis is open and free, and anyone can launch a collection. A script walked the flows below there in a real browser. Two parts take a day or more and have finished only on a local chain so far: hatching a chick, and a recovery, which started on mainnet on 2 January and can finish on the 4th.

[Open the site](https://qwaddle.app) · [For judges](JUDGES.md) · [Verify in two minutes](#verify-in-two-minutes) · [On chain](#on-chain) · [Known limits](#known-limits)

![Qwaddle on X Layer](docs/home.png)

## Try to steal it

One private key, published on the site. Two identical penguins: one in that key's ordinary wallet, one in the Nest the same wallet opened.

Press one button and the key is used on both. The [first penguin](contracts/src/Twin.sol) is stolen, every time. The [second](contracts/src/Heist.sol) stays. Then try a quantum key of your own, or a real signature copied from the chain. Every attempt is a real transaction, no wallet needed, and the contracts keep the score.

![One leaked key, two penguins: one stolen, one not](docs/heist.png)

## What it does

1. **Open a Nest.** A fingerprint or a password makes an ML-DSA-65 key on your device. The Nest is an account with no ordinary key at all. No wallet, no seed phrase, no OKB.
2. **Mint into it.** Genesis costs nothing, gas included. While our launch post is up, it asks for one thing: quote that post with your **minter card**, a trading card drawn from your X name. Our server [reads the post](server/quote.ts) before it pays; that you follow us is asked, not checked. The contract itself has no such door. Collections mint only to quantum-safe accounts, and only after X Layer has checked the signature.
3. **Trade from it.** Search, trending collections, filters by price, trait and quantum history, rarity ranks and one-click buying, all read straight from X Layer. An NFT stays in the Nest while it is listed. A buyer can pay from any wallet; the NFT lands in the buyer's own Nest.
4. **Launch your own.** Drop in finished images with a CSV of traits, mix pixel layers, or point at a folder on IPFS. Choose who goes first: a pasted list, the holders of another collection, or everyone with X Layer's PQSBT. Images and pixel art are stored whole on X Layer.
5. **Come back.** Genesis is 1,111 free penguins, one per account. One that stays in its Nest for a day, still Unbroken, brings its holder a free chick. The list is worked out from the chain, by [code](server/hatch.ts) whose key can hand out chicks and nothing else. PQSBT holders can take one straight away.
6. **Lose the key and keep the Nest.** A recovery code starts a two-day wait, then gives the Nest a new key. We pay that gas too. The old device shows an alarm and can stop it.

![A collection on Qwaddle](docs/collection.png)

<sub>The collection page during our rehearsal on testnet.</sub>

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
- **It can run for a long time on little.** A newcomer's first mint costs us about 0.00001 OKB of gas, so 1,000 newcomers cost about 0.01 OKB. The fee on one mint sold at 0.01 OKB covers about 25 of them. If our server stops, any wallet can send the same signed action.

## Built during the event

All contracts, accounts, the site and the gas server in this repository were written for X Layer during the event.

| | Before | Built for X Layer |
| --- | --- | --- |
| Accounts | A shared vault with one-time LMS signatures, checked by a contract, plus the wallet as co-signer | Nests: ML-DSA-65 and SLH-DSA, checked by X Layer; OKX's accounts and upgraded wallets recognised |
| Starting | A wallet and gas | A passkey or password, gas paid for you |
| Launching | Pixel layers | Finished images, pixel layers or IPFS, holder lists, two prices, changeable terms |
| New ideas | | Quantum history, birth signature, the heist, wallet check, chicks |
| Kept | | Penguin art, visual style, the on-chain pixel format |

An earlier Qwaddle ran on Robinhood Chain. Its Genesis mint was cancelled on 18 December 2026 and refunded. [Why we moved to X Layer](https://x.com/QwaddlePad/status/2139341324721471901).

## On chain

**X Layer mainnet, chain 196**, since 2 January 2027. Every source is published and matches the code on chain exactly: [Sourcify](https://repo.sourcify.dev/196/0xfeb897723756ee272b5650279c6698232b1be7ae).

| Contract | Address |
| --- | --- |
| Hub `Qwaddle` | [`0xfeb8…e7ae`](https://web3.okx.com/explorer/x-layer/address/0xfeb897723756ee272b5650279c6698232b1be7ae) |
| `NestFactory` | [`0x43e8…720b`](https://web3.okx.com/explorer/x-layer/address/0x43e8948d7900a297141d9e5449b85d203f3c720b) |
| `Market` | [`0xB831…1f62`](https://web3.okx.com/explorer/x-layer/address/0xB831469e03B07924236120ac29BEc2875D131f62) |
| Genesis `Collection`, 1,111 penguins | [`0xe45F…2357`](https://web3.okx.com/explorer/x-layer/address/0xe45F4eadf2Bd996d679e17d067D834EE549E2357) |
| Chicks `Collection` | [`0x8831…0ECC`](https://web3.okx.com/explorer/x-layer/address/0x88314c204d8d4E5E0DdcC4af24916276eFe20ECC) |
| `Heist` | [`0x8571…2098`](https://web3.okx.com/explorer/x-layer/address/0x8571893ee3b5944b4b27e821d229e4eb96ef2098) |
| `Twin` | [`0xb8a3…4c31`](https://web3.okx.com/explorer/x-layer/address/0xb8a3cdfa8d720a44a2f126241132d9bea1274c31) |
| Treasury, a Nest | [`0x3916…E48f`](https://web3.okx.com/explorer/x-layer/address/0x3916afDFB318C37C8d7a241C2115d829413eE48f) |

| What happened | Transaction |
| --- | --- |
| A new Nest opens and mints, authorised by ML-DSA-65 | [`0x5ba9e1…`](https://web3.okx.com/explorer/x-layer/tx/0x5ba9e1aa3aa53f55578ac527e3fa279c331715bd39907bca7f9bf9b2c112f7a6) |
| It lists the NFT | [`0x9aaaac…`](https://web3.okx.com/explorer/x-layer/tx/0x9aaaacd3384d816ab8d12db78f21276795d12ff9096f7c0ddee26ee1928b086e) |
| An ordinary wallet pays; the NFT lands in the buyer's new Nest, and the fee and royalty in the treasury | [`0x674e30…`](https://web3.okx.com/explorer/x-layer/tx/0x674e30c66c3b527b79aa6dc8528dc7fcff69513b5ab7ba2a3b261255d6a274aa) |
| The leaked key takes the penguin in its ordinary wallet | [`0x74c7f9…`](https://web3.okx.com/explorer/x-layer/tx/0x74c7f99ce4c28b8cb384e58c6fd168d8247911bd5528df79cd89bdb404031236) |
| The same key on the penguin in the Nest: refused | [`0xf0df7f…`](https://web3.okx.com/explorer/x-layer/tx/0xf0df7f1ce6df9a5786cae2a620798975f6f8a9b778fcaf805d8f12ba47791b65) |
| A theft with another ML-DSA key: refused | [`0x541af7…`](https://web3.okx.com/explorer/x-layer/tx/0x541af7148601d8f65de944b45ea045fad115d95463e236bb79bb852ceca7f0c1) |
| A theft with a copied real signature: refused | [`0xb2d2ae…`](https://web3.okx.com/explorer/x-layer/tx/0xb2d2ae91cf8be8f9ee65efda53dc2121439645f1671ac545bd8d039a50276449) |
| A Nest creates a collection of finished images | [`0xc68d63…`](https://web3.okx.com/explorer/x-layer/tx/0xc68d63c67f85a9268d55bcc3a17f39e36278c2cdcf2df6a3f2f83fe932b8cec3) |
| The SLH-DSA recovery key starts a recovery; it can finish on 4 January | [`0xbf8959…`](https://web3.okx.com/explorer/x-layer/tx/0xbf89592d4d825b67546b8772b14501be95d74b96076f2e5d081062c11e21cd31) |

These are our own tests, not users. The rehearsal on testnet 1952 is in [`1952.json`](app/public/deployments/1952.json).

## Run it yourself

| Check | Command |
| --- | --- |
| 76 contract tests: accounts, market, art, fixed review findings | `npm test -w contracts` |
| 12 gas server tests | `npm test -w server` |
| 3 fixed answers for keys and digests | `npm test -w packages/nest` |
| 10 questions to X Layer mainnet | `npm run proof` |
| The whole product in a real browser | `node app/e2e/flow.mjs` |
| What other people did, [our own accounts](contracts/our-accounts.json) left out | `npm run usage -- mainnet`, or **Numbers** at the foot of the site |
| Source code against the chain | `npm run verify -- mainnet` |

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

Furkan Akdoğan, solo: design, contracts, site. [GitHub](https://github.com/furkan3152) · [X](https://x.com/AkdoganCoin) · [Qwaddle on X](https://x.com/QwaddlePad)

MIT. The copy of OKX's X Layer SDK in `vendor/` is MIT or Apache-2.0, [by OKX](vendor/xlayer-pqc/ORIGIN.md).
