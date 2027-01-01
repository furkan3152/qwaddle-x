# Qwaddle

English · [中文](README.zh.md)

**NFTs that a stolen wallet key can't move.** A launchpad and marketplace on X Layer where every collection starts, trades and earns under post-quantum signatures that X Layer itself checks.

[![ci](https://github.com/furkan3152/qwaddle-x/actions/workflows/ci.yml/badge.svg)](https://github.com/furkan3152/qwaddle-x/actions/workflows/ci.yml) ![X Layer](https://img.shields.io/badge/X%20Layer-testnet%201952-1f6feb) [![MIT](https://img.shields.io/badge/licence-MIT-2ea043)](LICENSE)

> **Status, 1 January 2027:** live on X Layer testnet, where a script walked the flows below in a real browser. The newest parts (the second penguin of the heist, chicks, and the end of the two-day recovery wait) have run on a local chain so far. The account code is checked against X Layer mainnet on every push. Mainnet deployment is next.

[For judges](JUDGES.md) · [Verify in two minutes](#verify-in-two-minutes) · [On chain](#on-chain) · [Known limits](#known-limits)

![Qwaddle on X Layer](docs/home.png)

## Try to steal it

One private key, published on the site. Two identical penguins: one in that key's ordinary wallet, one in the Nest the same wallet opened.

Press one button and the key is used on both. The [first penguin](contracts/src/Twin.sol) is stolen, every time. The [second](contracts/src/Heist.sol) stays. Then try a quantum key of your own, or a real signature copied from the chain. Every attempt is a real transaction, no wallet needed, and the contracts keep the score.

## What it does

1. **Open a Nest.** A fingerprint or a password makes an ML-DSA-65 key on your device. The Nest is an account with no ordinary key at all. No wallet, no seed phrase, no OKB.
2. **Mint into it.** Collections mint only to quantum-safe accounts, and only after X Layer has checked the signature.
3. **Trade from it.** An NFT stays in the Nest while it is listed. A buyer can pay from any wallet; the NFT lands in the buyer's own Nest.
4. **Launch your own.** Drop in finished images with a CSV of traits, mix pixel layers, or point at a folder on IPFS. Choose who goes first: a pasted list, the holders of another collection, or everyone with X Layer's PQSBT. Images and pixel art are stored whole on X Layer.
5. **Come back.** A Genesis penguin that stays in its Nest for a day, still Unbroken, brings its holder a free chick. The list is worked out from the chain, by [code](server/hatch.ts) whose key can hand out chicks and nothing else. PQSBT holders can take one straight away.
6. **Lose the key and keep the Nest.** A recovery code starts a two-day wait, then gives the Nest a new key. We pay that gas too. The old device shows an alarm and can stop it.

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

**X Layer testnet, chain 1952.** Mainnet comes next; the site and this table will then point there. Every source is published and matches the code on chain exactly: [Sourcify](https://repo.sourcify.dev/1952/0x68d9672dc49a0e9505a55ccaeab49dcac66aa54e).

| Contract | Address |
| --- | --- |
| Hub `Qwaddle` | [`0x68d9…a54e`](https://web3.okx.com/explorer/xlayer-test/address/0x68d9672dc49a0e9505a55ccaeab49dcac66aa54e) |
| `NestFactory` | [`0xa2a0…470a`](https://web3.okx.com/explorer/xlayer-test/address/0xa2a01d481f79ab08842d7dd000dddc82f1d6470a) |
| `Market` | [`0xF5b4…4DB2`](https://web3.okx.com/explorer/xlayer-test/address/0xF5b4E000374a4194146e191b9E950d8F48494DB2) |
| Genesis `Collection` | [`0xA944…23e4`](https://web3.okx.com/explorer/xlayer-test/address/0xA9449e21a27d61D4f252674c4278BEBFED9523e4) |
| `Heist` | [`0x45e5…8a91`](https://web3.okx.com/explorer/xlayer-test/address/0x45e507d8543dae6025b58ad727e637b161ef8a91) |

| What happened | Transaction |
| --- | --- |
| A new Nest opens and mints, authorised by ML-DSA-65 | [`0xd2c168…`](https://web3.okx.com/explorer/xlayer-test/tx/0xd2c16861981448e9b1fd33a767a31bd44a8bbc0040d22cd0b7af3bbdc111c1d9) |
| It lists the NFT | [`0x3ee6f0…`](https://web3.okx.com/explorer/xlayer-test/tx/0x3ee6f0960cdafefa9c5862b0bed32672b7ccea3b0d3e2d524084150a9204d7eb) |
| An ordinary wallet pays; the NFT lands in the buyer's new Nest | [`0x4bd9aa…`](https://web3.okx.com/explorer/xlayer-test/tx/0x4bd9aa32552888974e80a2b4597c635fa7d885f85f43b20f1ad759efc85b1530) |
| It is sent to an ordinary wallet and becomes Broken | [`0x906443…`](https://web3.okx.com/explorer/xlayer-test/tx/0x906443358c2b695af09a3dc93af74a4309af89256d062a859579c9238040482a) |
| A theft with the leaked wallet key is refused | [`0xb3aebc…`](https://web3.okx.com/explorer/xlayer-test/tx/0xb3aebc6b88771547b19e32c30d98817c4cab71f83dcc005651379117fbc9e361) |
| A theft with another ML-DSA key is refused | [`0x0ff5ef…`](https://web3.okx.com/explorer/xlayer-test/tx/0x0ff5ef06ba1acbb7e908d054ef98c0659194398865492f77cf627818d8ba3e97) |
| A theft with a copied real signature is refused | [`0xa5c58d…`](https://web3.okx.com/explorer/xlayer-test/tx/0xa5c58d753dc08aac4710e683f463530c966e263f1ac5de61062695d0433f564b) |
| A Nest launches a collection of finished images, sealed on chain | [`0xc74cad…`](https://web3.okx.com/explorer/xlayer-test/tx/0xc74cadfd75ea38b0e0a1ec4b2b05e0544e290a1dac4ae3ad34a5b186124d0136) |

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
