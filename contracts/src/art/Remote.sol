// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Art} from "./Art.sol";
import {Text} from "./Text.sol";

/// @title Remote
/// @notice Art whose metadata already lives elsewhere, normally on IPFS: base + number + suffix.
contract Remote is Art {
    using Strings for uint256;

    struct Place {
        string base;
        string suffix;
    }

    mapping(address => Place) public placeOf;

    /// @notice For example `ipfs://<folder>/` and `.json`. Numbers start at 1.
    function set(address collection, string calldata base, string calldata suffix) external setup(collection) {
        Text.check(bytes(base), 8, 200);
        Text.check(bytes(suffix), 0, 12);
        placeOf[collection] = Place(base, suffix);
    }

    function isReady(address collection, uint256) external view override returns (bool) {
        return bytes(placeOf[collection].base).length != 0;
    }

    /// The quantum history is not in this metadata: it is on the collection, in isUnbroken().
    function tokenURI(address collection, Token calldata t) external view override returns (string memory) {
        return string.concat(placeOf[collection].base, (t.slot + 1).toString(), placeOf[collection].suffix);
    }

    function cover(address) external pure override returns (string memory) {
        return "";
    }
}
