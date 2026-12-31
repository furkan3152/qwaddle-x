// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// X Layer's own record of wallets that switched off their old (ECDSA) key.
interface IEoaPolicy {
    function isEoaSignDisabled(address account) external view returns (bool);
}

/// X Layer's register of its official post-quantum accounts.
interface IAccountRegistry {
    function registeredAccounts(address account) external view returns (bool);
}

/// The part of an official post-quantum account that says who controls it.
interface IOfficialAccount {
    function getOwnerKeys() external view returns (bytes32[] memory);
    function getOwnerConfig(bytes32 key) external view returns (address validator, uint256 config);
}

/**
 * @title XLayerAccounts
 * @notice Recognises the two kinds of post-quantum account that X Layer and OKX Wallet provide.
 *
 * - An official account: a contract in X Layer's register, whose every owner is an ML-DSA-65
 *   key. Each owner names a validator contract. Only the two that call X Layer's ML-DSA-65
 *   precompile and nothing else are accepted; one added later counts as ordinary.
 * - An upgraded wallet: an ordinary address that delegates to code through EIP-7702 and has
 *   switched its ECDSA key off in `EoaPolicy`.
 *
 * Both can change (a key switched back on, an owner added), so callers ask again every time.
 * And both can be asked only for their word: an owner may replace the code of such an account, and
 * no contract can see that. They are welcome everywhere here, but only a Nest, whose code can never
 * change, keeps an NFT's history Unbroken.
 *
 * An account's own answers get a fixed amount of gas, so a hostile one cannot spoil a longer read.
 * Neither X Layer contract is published with source; we read their behaviour from the chain.
 */
abstract contract XLayerAccounts {
    uint256 private constant MAX_OWNERS = 8;
    /// Four times what the real accounts used when we measured them (about 15,000 each).
    uint256 private constant ANSWER_GAS = 60_000;

    error MoreGas();

    IEoaPolicy public immutable policy;
    /// Zero where X Layer has no register (testnet).
    IAccountRegistry public immutable registry;
    address public immutable validatorA;
    address public immutable validatorB;

    constructor(IEoaPolicy policy_, IAccountRegistry registry_, address validatorA_, address validatorB_) {
        policy = policy_;
        registry = registry_;
        validatorA = validatorA_;
        validatorB = validatorB_;
    }

    /// @notice True for an ordinary address that switched its ECDSA key off.
    function hasUpgradedWallet(address who) public view returns (bool) {
        return _delegates(who) && policy.isEoaSignDisabled(who);
    }

    /// @notice True for an official X Layer account that only ML-DSA-65 keys own right now.
    function isOfficialAccount(address who) public view returns (bool) {
        if (address(registry) == address(0) || who.code.length == 0 || _delegates(who)) return false;
        if (!registry.registeredAccounts(who)) return false;
        // The largest answer accepted: offset, length and MAX_OWNERS keys.
        (bool ok, uint256[] memory r) = _ask(who, abi.encodeCall(IOfficialAccount.getOwnerKeys, ()), 2 + MAX_OWNERS);
        if (!ok || r[0] != 32 || r[1] == 0 || r[1] > MAX_OWNERS) return false;
        for (uint256 i = 0; i < r[1]; ++i) {
            (bool known, uint256[] memory c) = _ask(who, abi.encodeCall(IOfficialAccount.getOwnerConfig, (bytes32(r[2 + i]))), 2);
            if (!known || c[0] == 0 || (c[0] != uint160(validatorA) && c[0] != uint160(validatorB))) return false;
        }
        return true;
    }

    /// Copies at most `words` of the answer, whatever its real length. A failed or silent account is
    /// a "no". Too little gas to ask properly is not an answer, so that reverts: otherwise a caller
    /// could starve the question and have a good account written down as a bad one.
    function _ask(address who, bytes memory data, uint256 words) private view returns (bool ok, uint256[] memory r) {
        r = new uint256[](words);
        uint256 gasLimit = ANSWER_GAS;
        // A call may pass on 63/64 of what is left; this keeps the full amount within that.
        if (gasleft() < gasLimit + gasLimit / 32 + 3_000) revert MoreGas();
        assembly ("memory-safe") {
            ok := staticcall(gasLimit, who, add(data, 32), mload(data), add(r, 32), mul(words, 32))
            ok := and(ok, gt(returndatasize(), 63))
        }
    }

    /// An EIP-7702 delegation is exactly 0xef0100 and an address.
    function _delegates(address who) private view returns (bool) {
        bytes memory code = who.code;
        return code.length == 23 && bytes3(code) == 0xef0100;
    }
}
