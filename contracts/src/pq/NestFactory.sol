// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Nest} from "./Nest.sol";

/**
 * @title NestFactory
 * @notice Makes Nests. The address depends only on the two public keys, so it is known (and
 *         can be paid or sent NFTs) before the Nest exists, and nobody else can take it.
 *         The factory has no owner and no power over a Nest once it is made.
 */
contract NestFactory {
    address public immutable implementation;
    mapping(address => bool) public isNest;
    address[] private _nests;

    event NestCreated(address indexed nest, bytes32 indexed mainKey, bytes32 recoveryKey);

    error BadKey();

    constructor() {
        implementation = address(new Nest());
    }

    /// @param mainKey keccak256 of the ML-DSA-65 public key.
    /// @param recoveryKey the 32-byte SLH-DSA-SHA2-128s public key.
    function nestOf(bytes32 mainKey, bytes32 recoveryKey) public view returns (address) {
        return Clones.predictDeterministicAddressWithImmutableArgs(
            implementation, abi.encode(mainKey, recoveryKey), bytes32(0)
        );
    }

    /// @notice Deploys the Nest for these keys, or returns it if it is already there.
    function create(bytes32 mainKey, bytes32 recoveryKey) public returns (Nest nest) {
        if (mainKey == 0 || recoveryKey == 0) revert BadKey();
        address at = nestOf(mainKey, recoveryKey);
        if (!isNest[at]) {
            Clones.cloneDeterministicWithImmutableArgs(implementation, abi.encode(mainKey, recoveryKey), bytes32(0));
            isNest[at] = true;
            _nests.push(at);
            emit NestCreated(at, mainKey, recoveryKey);
        }
        return Nest(payable(at));
    }

    /// @notice First use in one transaction: create the Nest, then run its first signed batch.
    function createAndExecute(
        bytes32 mainKey,
        bytes32 recoveryKey,
        Nest.Call[] calldata calls,
        uint256 deadline,
        bytes calldata pk,
        bytes calldata sig
    ) external payable returns (bytes[] memory) {
        return create(mainKey, recoveryKey).execute{value: msg.value}(calls, deadline, pk, sig);
    }

    function nestCount() external view returns (uint256) {
        return _nests.length;
    }

    function nestAt(uint256 i) external view returns (address) {
        return _nests[i];
    }
}
