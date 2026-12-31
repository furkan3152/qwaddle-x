// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Local tests only. Stands where X Layer's precompile is and answers 1 for exactly the inputs
/// the test registered. The test registers an input only after checking the signature for real,
/// off chain, with OKX's xlayer-pqc SDK. scripts/live-proof.ts runs against the real precompiles.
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

/// Stands for X Layer's register of official post-quantum accounts.
contract RegistryStand {
    mapping(address => bool) public registeredAccounts;

    function register(address account, bool on) external {
        registeredAccounts[account] = on;
    }
}

/// Stands for an official post-quantum account. It does what its tester tells it to.
contract AccountStand {
    bytes32[] private _keys;
    mapping(bytes32 => address) private _validators;

    function addOwner(bytes32 key, address validator) external {
        _keys.push(key);
        _validators[key] = validator;
    }

    function getOwnerKeys() external view returns (bytes32[] memory) {
        return _keys;
    }

    function getOwnerConfig(bytes32 key) external view returns (address, uint256) {
        return (_validators[key], 0);
    }

    function run(address to, bytes calldata data) external payable returns (bytes memory) {
        (bool ok, bytes memory r) = to.call{value: msg.value}(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(r, 32), mload(r))
            }
        }
        return r;
    }
}

/// A receiver that refuses OKB until told otherwise.
contract Refuser {
    bool public open;

    function setOpen(bool open_) external {
        open = open_;
    }

    function withdraw(address market, address to) external {
        (bool ok,) = market.call(abi.encodeWithSignature("withdrawOwed(address)", to));
        require(ok);
    }

    receive() external payable {
        require(open);
    }
}
