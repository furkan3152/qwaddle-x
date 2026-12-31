// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/**
 * @title XLayerPQ
 * @notice The two post-quantum signature checks X Layer runs natively, as a Solidity library.
 *
 * ML-DSA-65 (FIPS 204, lattices):      pk(1952) || sig(3309) || msg
 * SLH-DSA-SHA2-128s (FIPS 205, hashes): pk(32)   || msg(32)   || sig(7856)
 *
 * Both precompiles answer with one 32-byte word: 1 is valid, 0 is not. On a chain without
 * them the call "succeeds" with no return data, so an answer that is not exactly one word
 * equal to 1 is treated as invalid: a missing precompile can never approve anything.
 */
library XLayerPQ {
    address internal constant ML_DSA_65 = 0x786C617965720000000000000000000000000100;
    address internal constant SLH_DSA_SHA2_128S = 0x786C617965720000000000000000000000000101;

    uint256 internal constant ML_DSA_PK = 1952;
    uint256 internal constant ML_DSA_SIG = 3309;
    uint256 internal constant SLH_DSA_SIG = 7856;

    function verifyMLDSA(bytes calldata pk, bytes calldata sig, bytes32 digest) internal view returns (bool) {
        if (pk.length != ML_DSA_PK || sig.length != ML_DSA_SIG) return false;
        return _ask(ML_DSA_65, abi.encodePacked(pk, sig, digest));
    }

    function verifySLHDSA(bytes32 pk, bytes calldata sig, bytes32 digest) internal view returns (bool) {
        if (sig.length != SLH_DSA_SIG) return false;
        return _ask(SLH_DSA_SHA2_128S, abi.encodePacked(pk, digest, sig));
    }

    function _ask(address precompile, bytes memory input) private view returns (bool valid) {
        assembly ("memory-safe") {
            mstore(0, 0)
            let ok := staticcall(gas(), precompile, add(input, 32), mload(input), 0, 32)
            valid := and(and(ok, eq(returndatasize(), 32)), eq(mload(0), 1))
        }
    }
}
