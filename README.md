# Qwaddle

**NFTs that a stolen wallet key can't move.** A launchpad and marketplace on X Layer where every collection starts, trades and earns under post-quantum signatures that X Layer itself verifies.

> **Status, 31 December 2026:** live on X Layer testnet, with every flow below run there in a real browser (the end of the two-day recovery wait has only been tested locally). Mainnet deployment comes next; until then only the account code has been checked against mainnet's precompiles, by the command below.

![Qwaddle on X Layer testnet](docs/home.png)

## For judges

| Criterion | What to look at |
| --- | --- |
| Post-quantum integration | Every mint, listing, sale and transfer is authorised by **ML-DSA-65**, checked by the native precompile. Recovery uses **SLH-DSA-SHA2-128s**, the other one. Signing uses [OKX's own SDK](vendor/xlayer-pqc/ORIGIN.md). [How it fits together](#post-quantum-integration) |
| Built around OKX Wallet's upgrade and SBTs | PQSBT holders have their own early door to a mint. A wallet that switched its old key off in X Layer's `EoaPolicy` counts as quantum-safe everywhere here, with no Nest needed |
| Growth and on-chain activity | No wallet, seed phrase or OKB needed to start: fingerprint, mint, done. Token communities launch for their own holders. [Who it is for](#who-it-is-for-and-who-pays) |
| Commercial use | 2.5% of paid mints and 1% of sales, taken in the contracts, paid to a Nest |
| Completeness | Launchpad, market, accounts, recovery and a public break-in challenge, all working end to end. [Tests](#run-it-yourself) |

## Verify in two minutes

You need Node 22 and nothing else: no wallet, no key, no OKB.

```bash
git clone https://github.com/furkan3152/qwaddle-x && cd qwaddle-x && npm install
npm run proof
```

It runs our real account code against X Layer mainnet's real precompiles and prints what they answer:

```
ok    refused   an ordinary wallet signature (ECDSA)
ok    refused   someone else's ML-DSA key
ok    refused   the right signature with one bit changed
ok    refused   the right signature on different calls
ok    accepted  the owner's ML-DSA-65 signature  (48196 gas)
ok    refused   the same signature a second time
ok    accepted  the SLH-DSA recovery key, starting a recovery  (106148 gas)
```

The site's **Check** page asks the ML-DSA precompile the same kind of questions from your browser.

## The problem

Most stolen NFTs are lost the same way: someone gets one signature or one private key and takes everything. Quantum computers would add a second way in, because a wallet shows its public key with its first transaction. An NFT has it worse than a token: it is unique, it is held for years, and moving it to safety later does not prove where it was in between.

## What Qwaddle does

1. **Open a Nest.** A fingerprint or a password makes an ML-DSA-65 key on your device. The Nest is an account with no ordinary key at all.
2. **Mint into it.** The contract mints only to quantum-safe accounts, and only after X Layer has checked your signature.
3. **Trade from it.** NFTs stay in the Nest while listed. A buyer pays from any wallet, and the NFT lands in the buyer's Nest.
4. **Launch your own.** Upload pixel layers, let your token's holders in first, earn from every sale. Art and rules live on chain.

Two things that only make sense here:

- **Quantum history.** Each NFT records whether an account that an ordinary key can move has held it. *Unbroken* can't be bought back once lost. That is worth something only if it starts at the mint, which is why the mint enforces it.
- **The heist.** One Nest holds a penguin, and the private key of the wallet that opened it is published on the site. Anyone can try to steal it. Every attempt is a real call to the real contract, and the contract keeps the score.

## Post-quantum integration

| Piece | How |
| --- | --- |
| ML-DSA-65 precompile `0x786C…0100` | Main key of every Nest: [`XLayerPQ.sol`](contracts/src/pq/XLayerPQ.sol), [`Nest.sol`](contracts/src/pq/Nest.sol). 9,000 gas for the check |
| SLH-DSA-SHA2-128s precompile `0x786C…0101` | Recovery key: it can only replace a lost main key, after two days in which the owner can stop it. Different mathematics, so one break does not open both |
| [`okx/xlayer-sdk`](https://github.com/okx/xlayer-sdk) | Key generation, signing and input checks: [`packages/nest`](packages/nest/src/index.ts) |
| EIP-712 | One readable digest per batch, bound to chain, account, nonce and deadline |
| `EoaPolicy` | [`Qwaddle.isQuantumSafe`](contracts/src/Qwaddle.sol): a Nest, or a wallet whose old key is off |
| PQSBT | Its own mint door, one place per badge. The badge holder signs a pass that names one Nest |

**Without the precompiles nothing here works**: there is no ordinary key to fall back on, no owner, no admin and no upgrade.

What stays ordinary, plainly: the wallet that pays gas (it can only pay or refuse), money outside a Nest, mint passes, X Layer's own sequencer and bridge, and this website's HTTPS.

## Built during the event

An earlier Qwaddle ran on Robinhood Chain. Its Genesis mint was cancelled on 18 December 2026 and refunded. This is a new system written for X Layer between 30 December and 6 January.

| | Before | Built for X Layer |
| --- | --- | --- |
| Accounts | A shared vault with one-time LMS signatures, verified by a contract, plus the wallet as co-signer | Nests: ML-DSA-65 and SLH-DSA, verified by X Layer's precompiles |
| Contracts | | `XLayerPQ`, `Nest`, `NestFactory`, `Qwaddle`, `Collection`, `Market`, `Heist`: new |
| Starting | Wallet and gas needed | Passkey or password, gas paid for you |
| New ideas | | Quantum history, the heist, PQSBT and upgraded-wallet doors, wallet check |
| Kept | | Penguin art, visual style, and the on-chain pixel format (`PixelLayers`, `PixelRenderer`) |

## On chain

### X Layer testnet (chain 1952)

| Contract | Address |
| --- | --- |
| Hub `Qwaddle` | [`0x270a…07e7`](https://web3.okx.com/explorer/xlayer-test/address/0x270a1b5f441bf0f494dcd2ac23b515819a1007e7) |
| `NestFactory` | [`0xbf8c…58ca`](https://web3.okx.com/explorer/xlayer-test/address/0xbf8c91f144a4f421e39022e921d6f8d870e558ca) |
| `Market` | [`0x4493…F63c`](https://web3.okx.com/explorer/xlayer-test/address/0x4493359fB7EACD5F481DCc918F9fCC57Be3eF63c) |
| Genesis `Collection` | [`0xA9d8…A3dc`](https://web3.okx.com/explorer/xlayer-test/address/0xA9d89b04204459fFb138a9Ee11eA6D6f7c01A3dc) |
| `Heist` | [`0x1d31…5b1c`](https://web3.okx.com/explorer/xlayer-test/address/0x1d317f9e65931c101abf4b91d1ffdcaeb3735b1c) |

| What happened | Transaction |
| --- | --- |
| A new Nest is opened and mints, authorised by ML-DSA-65 | [`0x17af54…`](https://web3.okx.com/explorer/xlayer-test/tx/0x17af54b81f650ac52effc815f3a6b61deaa0aa72a4f72c2334f3545c77751486) |
| It lists the NFT | [`0xcad3d6…`](https://web3.okx.com/explorer/xlayer-test/tx/0xcad3d64ddf9227f9fb884b77e62b36f5de310667d7a123f2ce856f0a9410f42a) |
| An ordinary wallet pays; the NFT goes into the buyer's new Nest | [`0xc4fbc7…`](https://web3.okx.com/explorer/xlayer-test/tx/0xc4fbc7f39ceb965f2fa6c67fa13cbd8fb28ed4b5230fba1981a3fe973a44bbf9) |
| It is sent to an ordinary wallet and becomes Broken | [`0x2a4792…`](https://web3.okx.com/explorer/xlayer-test/tx/0x2a4792fb37ccce7ed1276064d7a6dc665748643d9517eb45a422e301704a0339) |
| Theft with the leaked wallet key: refused, `BadSignature` | [`0x9560ec…`](https://web3.okx.com/explorer/xlayer-test/tx/0x9560ecb61074940731d83ee77a3930948a2bf35dc44e017b8a67959d9ede9554) |
| Theft with another ML-DSA key: refused | [`0xbcfd63…`](https://web3.okx.com/explorer/xlayer-test/tx/0xbcfd636ec17802a07df1b5c570f797daacb18ff3628212f8a79e5792a7f29c33) |
| Theft with a copied real signature: refused | [`0x99c0b3…`](https://web3.okx.com/explorer/xlayer-test/tx/0x99c0b35d84d32107684806bce865369c46aa53a47bf69ee4559935aa3bfbc1ff) |

These come from our own test run, not from users. PQSBT exists only on mainnet, so its door is closed on testnet.

## Who it is for, and who pays

**Token communities**, Pump.fun ones first. They have thousands of holders and nothing for them to do between price moves. A creator pastes the list of holders, uploads art and has a collection in minutes.

**Collectors** who hold for years, the people for whom a future break matters most.

Creators pay 2.5% of a paid mint; sellers pay 1% of a sale, and creators keep up to 10%. Free mints are free. Next: collection offers, more art sizes, and support for OKX Wallet's post-quantum accounts as they ship; upgraded wallets already pass `isQuantumSafe`.

## Run it yourself

```bash
npm test                      # contracts and gas server
npm run chain                 # local X Layer stand-in: real signatures, checked with the SDK
npm run deploy -w contracts -- local
npm run dev                   # with VITE_CHAIN_ID=31337
node app/e2e/flow.mjs         # the whole product in a real browser
```

```
contracts/   Solidity, tests, deployment, the live proof
packages/    @qwaddle/nest: keys, digests, signatures
app/         the site (React, viem)
server/      pays gas for signed Nest actions, reveals art; holds no user's key
```

## Known limits

- **Not audited by a third party.** Keep only what you can afford to lose.
- A stolen device with an unlocked Nest is still a stolen device. Post-quantum keys do not fix that.
- `EoaPolicy` belongs to X Layer, which can upgrade it, and a wallet can switch its old key back on. Qwaddle then shows its NFTs as Broken, and anyone can make that permanent with `report`. Off and on again between two looks goes unseen; a Nest has no such switch.
- The gas server is a convenience. If it stops, any wallet can send the same signed action.

## Team

Furkan Akdoğan, solo: design, contracts, site. [GitHub](https://github.com/furkan3152) · [X](https://x.com/AkdoganCoin)

MIT. The X Layer SDK copy is MIT or Apache-2.0, by OKX.
