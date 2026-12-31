// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Local tests only. Stands where X Layer's precompile is and answers 1 for exactly the inputs
/// the test registered. The test registers an input only after checking the signature for real,
/// off chain, with OKX's xlayer-pqc SDK. test/live.mjs runs against the real precompiles.
contract PrecompileStand {
    mapping(bytes32 => bool) public valid;

    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length == 36 && bytes4(input[:4]) == 0x52656773) {
            valid[bytes32(input[4:36])] = true;
            return "";
        }
        return abi.encode(valid[keccak256(input)] ? uint256(1) : uint256(0));
    }
}

contract PolicyStand {
    mapping(address => bool) public isEoaSignDisabled;

    function set(address who, bool off) external {
        isEoaSignDisabled[who] = off;
    }
}

contract BadgeStand {
    mapping(address => uint256) public balanceOf;

    function give(address who) external {
        balanceOf[who] = 1;
    }
}
