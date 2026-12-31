// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Art} from "./Art.sol";
import {Text} from "./Text.sol";

/// @title Remote
/// @notice Art whose metadata already lives on IPFS or Arweave: base + number + suffix. Addresses
///         there name their own content, so what is sealed cannot be swapped later.
contract Remote is Art {
    using Strings for uint256;

    struct Place {
        string base;
        string suffix;
    }

    mapping(address => Place) public placeOf;

    /// @notice For example `ipfs://<folder>/` and `.json`. Numbers start at 1.
    function set(address collection, string calldata base, string calldata suffix) external setup(collection) {
        Text.check(bytes(base), 12, 200);
        bytes12 head = bytes12(bytes(base));
        // ipfs://ipns/ is a name whose owner can point it somewhere else.
        if ((bytes7(head) != "ipfs://" && bytes5(head) != "ar://") || head == "ipfs://ipns/") revert BadArt();
        Text.check(bytes(suffix), 0, 12);
        placeOf[collection] = Place(base, suffix);
    }

    function isReady(address collection, uint256) external view override returns (bool) {
        return bytes(placeOf[collection].base).length != 0;
    }

    /// The quantum history is not in this metadata: it is on the collection, in historyOf().
    function tokenURI(address collection, Token calldata t) external view override returns (string memory) {
        return string.concat(placeOf[collection].base, (t.slot + 1).toString(), placeOf[collection].suffix);
    }

    function cover(address) external pure override returns (string memory) {
        return "";
    }
}
