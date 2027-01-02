# Qwaddle

[English](README.md) · 中文

**钱包私钥被盗，NFT 也转不走。** Qwaddle 是 X Layer 上的 NFT 发行与交易平台：每个系列从铸造、交易到收益，都由抗量子签名授权，并由 X Layer 自己验证。

**已上线 X Layer 主网：[qwaddle.app](https://qwaddle.app)**

[评委页面](JUDGES.md) · [链上地址与交易](README.md#on-chain) · [已知限制](README.md#known-limits)

![Qwaddle](docs/home.png)

## 来偷这只企鹅

一把公开的私钥，两只一样的企鹅：一只在这把私钥的普通钱包里，另一只在同一钱包创建的 Nest 里。点一下按钮，用它同时去偷这两只：[第一只](contracts/src/Twin.sol)每次都会被偷走，[第二只](contracts/src/Heist.sol)偷不走。你也可以用自己的量子密钥，或从链上复制的真实签名来尝试。不需要钱包，每次尝试都是真实交易。

## 它能做什么

1. **打开 Nest。** 用指纹或密码在你的设备上生成 ML-DSA-65 密钥。Nest 是一个完全没有普通私钥的账户：无需钱包、助记词或 OKB。
2. **铸造。** 只有 X Layer 验证签名之后，NFT 才会进入 Nest。
3. **交易。** 挂单期间 NFT 一直留在卖家的 Nest 里。买家可以用任何钱包付款，NFT 直接进入买家自己的 Nest。
4. **发行。** 拖入成品图片、组合像素图层，或填写 IPFS 文件夹；选择谁优先：粘贴的名单、另一个系列的持有者，或 PQSBT 持有者。图片完整存储在 X Layer 上。
5. **再次回来。** Genesis 共 1,111 只免费企鹅，每个账户一只。企鹅在 Nest 里保留一天且仍为 Unbroken，持有者即可免费领取一只小企鹅；PQSBT 持有者可以直接领取。
6. **丢了密钥也不会丢 Nest。** 恢复码在两天等待后为 Nest 换上新密钥，期间旧设备会报警并可取消。

两个特别之处：

- **量子历史。** 每个 NFT 都记录谁曾经能移动它。*Unbroken*：只有 Nest；*Trusted*：也包括 X Layer 官方抗量子账户；*Broken*：曾被普通私钥控制。这个标记只会变差，不会恢复。
- **诞生签名。** 铸造时的 ML-DSA-65 签名永久公开。任何人都可以让 X Layer 再验证一次，再改动一个比特，看它被拒绝。

## 抗量子集成

| X Layer 组件 | 用途 |
| --- | --- |
| ML-DSA-65 预编译合约 | 授权 Nest 的一切操作：铸造、挂单、购买、转出、发行 |
| SLH-DSA-SHA2-128s 预编译合约 | 恢复密钥：只能更换丢失的主密钥，并需等待两天，期间主人可以取消 |
| OKX 官方抗量子账户 | 通过链上注册表识别，无需 Nest 即可铸造、持有、发行和出售 |
| `EoaPolicy` | 已关闭旧私钥的钱包同样被接受 |
| PQSBT | 持有者拥有专属的铸造入口，每枚徽章一个名额 |
| [`okx/xlayer-sdk`](https://github.com/okx/xlayer-sdk) | 密钥、签名与输入检查 |

没有这些预编译合约，这里什么都无法运行：没有备用私钥、没有管理员、不能升级。

## 两分钟验证

只需要 Node 22，无需钱包、私钥或 OKB：

```bash
git clone https://github.com/furkan3152/qwaddle-x && cd qwaddle-x && npm install
npm run proof
```

它用我们真实的账户代码，向 X Layer **主网**的真实预编译合约和账户注册表提出十个问题。

## 为谁而做，谁付费

- **代币社区**：粘贴持有者名单、拖入图片，几分钟即可为自己的持有者发行系列。
- **长期收藏者**：对他们来说，一次私钥被盗的代价最大。
- 创作者支付付费铸造的 2.5%，卖家支付成交价的 1%。费率写在合约里，永远不能提高。免费铸造不收费。

## 团队

Furkan Akdoğan，独立开发者：设计、合约与网站。[GitHub](https://github.com/furkan3152) · [X](https://x.com/AkdoganCoin) · [Qwaddle 官方 X](https://x.com/QwaddlePad)
