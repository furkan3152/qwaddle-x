// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Nest} from "../pq/Nest.sol";
import {NestFactory} from "../pq/NestFactory.sol";
import {IAccountRegistry, IEoaPolicy, XLayerAccounts} from "../pq/XLayerAccounts.sol";

/// Never deployed. scripts/live-proof.ts runs this constructor with eth_call against X Layer's
/// real nodes, so the real contract code meets the real precompiles without spending anything.
contract LiveProof {
    /// Sends each of `steps` (complete calldata) to a fresh Nest and reports what it answered.
    constructor(bytes32 mainKey, bytes32 recoveryKey, bytes[] memory steps) {
        Nest nest = new NestFactory().create(mainKey, recoveryKey);
        bool[] memory ok = new bool[](steps.length);
        uint256[] memory used = new uint256[](steps.length);
        for (uint256 i = 0; i < steps.length; ++i) {
            uint256 g = gasleft();
            (ok[i],) = address(nest).call(steps[i]);
            used[i] = g - gasleft();
        }
        bytes memory out = abi.encode(address(nest), ok, used);
        assembly ("memory-safe") {
            return(add(out, 32), mload(out))
        }
    }
}

contract PlainAccounts is XLayerAccounts {
    constructor(IEoaPolicy p, IAccountRegistry r, address a, address b) XLayerAccounts(p, r, a, b) {}
}

/// Never deployed either: asks our account check about real addresses on X Layer mainnet.
contract AccountsProbe {
    constructor(IEoaPolicy p, IAccountRegistry r, address a, address b, address[] memory who) {
        PlainAccounts accounts = new PlainAccounts(p, r, a, b);
        bool[] memory safe = new bool[](who.length);
        for (uint256 i = 0; i < who.length; ++i) {
            safe[i] = accounts.isOfficialAccount(who[i]) || accounts.hasUpgradedWallet(who[i]);
        }
        bytes memory out = abi.encode(safe);
        assembly ("memory-safe") {
            return(add(out, 32), mload(out))
        }
    }
}
