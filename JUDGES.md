# For judges

**Qwaddle: NFTs that a stolen wallet key can't move.** A launchpad and market on X Layer. Its accounts, Nests, have no ordinary key; X Layer's own ML-DSA-65 and SLH-DSA checks are the only way in.

中文简介：Qwaddle 是 X Layer 上的 NFT 发行与交易平台。账户（Nest）没有普通私钥，只能通过 X Layer 原生的 ML-DSA-65 与 SLH-DSA 验证来操作。即使钱包私钥被盗，NFT 也转不走。

> **Live on X Layer mainnet: [qwaddle.app](https://qwaddle.app).** Nothing to install, and we pay the gas. [Addresses and transactions](README.md#on-chain).

## One minute

1. Open [the heist](https://qwaddle.app/#/heist) and press **Use the key on both**. One leaked key, two penguins: the one in the ordinary wallet is stolen, the one in the Nest is not. No wallet needed.
2. Follow both transactions to the explorer.

## Five minutes

1. Open [the mint](https://qwaddle.app/#/?judge=1) and press **Mint for free**. This link skips the post on X that other visitors are asked for. A fingerprint or a password opens your Nest on the way.
2. On your NFT's page, ask X Layer to check its birth signature, then change one bit.
3. Drop a few images into [**Launch**](https://qwaddle.app/#/create) and make a collection. It costs about 0.0003 OKB, which your Nest pays.
4. Run the proof. Node 22, no wallet, no key:

```bash
git clone https://github.com/furkan3152/qwaddle-x && cd qwaddle-x && npm install
npm run proof
```

```
ok    refused   an ordinary wallet signature (the Nest has no use for ECDSA)
ok    refused   a valid signature by someone else's ML-DSA key
ok    refused   the owner's signature with one bit changed
ok    refused   the owner's signature on different calls
ok    accepted  the owner's ML-DSA-65 signature  (48196 gas)
ok    refused   the same signature a second time
ok    accepted  the SLH-DSA recovery key, starting a recovery  (106148 gas)
ok    yes  an official X Layer post-quantum account
ok    no   a fresh ordinary wallet
ok    no   a contract that is no such account (X Layer's own register)
```

Our account code runs here against X Layer mainnet's real precompiles, policy and register. The ordinary signature is refused for its size before any precompile is asked; the wrong and altered ML-DSA signatures are refused by the precompile.

## Against the criteria

| Criterion | What we bring | Check it |
| --- | --- | --- |
| Commercialization | Token communities launch for their own holders; collectors hold for years. 2.5% of paid mints and 1% of sales, taken in the contract, fixed for ever | [`Qwaddle.sol`](contracts/src/Qwaddle.sol) · [Who pays](README.md#who-it-is-for-and-who-pays) |
| Users and on-chain activity | Nothing to install or buy before the first mint. A penguin that stays Unbroken for a day brings a free chick, and creators can launch for the holders of any collection here. A public page counts what others did and leaves our accounts out | [**Numbers**](https://qwaddle.app/#/stats) · `npm run usage` · [our accounts](contracts/our-accounts.json) |
| Post-quantum integration | Both precompiles, OKX's SDK, OKX's post-quantum accounts, `EoaPolicy` and PQSBT, each doing a job. Any contract can call the same check | [Table](README.md#post-quantum-integration) · [`Nest.sol`](contracts/src/pq/Nest.sol) · [`XLayerAccounts.sol`](contracts/src/pq/XLayerAccounts.sol) |
| Completeness and experience | Launch, mint, list, buy, send, recover and the heist work end to end, on mainnet | [CI](https://github.com/furkan3152/qwaddle-x/actions) · [`flow.mjs`](app/e2e/flow.mjs) walks it all in a browser |

## Facts

| | |
| --- | --- |
| Addresses and transactions | [README, On chain](README.md#on-chain) |
| New in this event | All account, market, launch and heist contracts, the site and the gas server |
| Reused | Penguin art, visual style, the on-chain pixel format. [Before and after](README.md#built-during-the-event) |
| Team | Furkan Akdoğan, solo |

## What we do not claim

- No third-party audit.
- The wallet that pays gas, X Layer's sequencer and bridge, and this site's HTTPS are not post-quantum.
- Transactions in our tables are our own tests, not users.
- A Nest is not a person. One person can open several.
