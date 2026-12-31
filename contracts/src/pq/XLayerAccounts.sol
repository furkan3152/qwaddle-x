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
 * Neither X Layer contract is published with source; we read their behaviour from the chain.
 */
abstract contract XLayerAccounts {
    uint256 private constant MAX_OWNERS = 8;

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
        bytes32[] memory keys = IOfficialAccount(who).getOwnerKeys();
        if (keys.length == 0 || keys.length > MAX_OWNERS) return false;
        for (uint256 i = 0; i < keys.length; ++i) {
            (address validator,) = IOfficialAccount(who).getOwnerConfig(keys[i]);
            if (validator == address(0) || (validator != validatorA && validator != validatorB)) return false;
        }
        return true;
    }

    /// An EIP-7702 delegation is exactly 0xef0100 and an address.
    function _delegates(address who) private view returns (bool) {
        bytes memory code = who.code;
        return code.length == 23 && bytes3(code) == 0xef0100;
    }
}
