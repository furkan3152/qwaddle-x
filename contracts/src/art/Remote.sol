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

    /// @notice `ipfs://<folder's hash>/` or `ar://<transaction>/`, with more folders after it if need
    ///         be, and for example `.json`. Numbers start at 1. Names that can be pointed somewhere
    ///         else later (IPNS, ArNS, "..") are refused, written plainly or in disguise.
    function set(address collection, string calldata base, string calldata suffix) external setup(collection) {
        Text.check(bytes(base), 48, 200);
        Text.check(bytes(suffix), 0, 12);
        _checkBase(bytes(base));
        for (uint256 i = 0; i < bytes(suffix).length; ++i) {
            if (!_plain(bytes(suffix)[i]) && bytes(suffix)[i] != ".") revert BadArt();
        }
        placeOf[collection] = Place(base, suffix);
    }

    function _checkBase(bytes calldata b) private pure {
        bool ipfs = bytes7(b) == "ipfs://";
        if (!ipfs && bytes5(b) != "ar://") revert BadArt();
        uint256 start = ipfs ? 7 : 5;
        uint256 i = start;
        while (i < b.length && b[i] != "/") {
            if (!_plain(b[i])) revert BadArt();
            ++i;
        }
        // An IPFS hash has 46 characters or more, an Arweave transaction exactly 43.
        if (ipfs ? i - start < 46 : i - start != 43) revert BadArt();
        for (; i < b.length; ++i) {
            if (!_plain(b[i]) && b[i] != "/" && !(b[i] == "." && b[i - 1] != "." && b[i - 1] != "/")) revert BadArt();
        }
        if (b[b.length - 1] == ".") revert BadArt();
    }

    function _plain(bytes1 c) private pure returns (bool) {
        return (c >= "0" && c <= "9") || (c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || c == "-" || c == "_";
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
