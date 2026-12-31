// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Checks on text that creators write and that later goes into JSON as it is.
library Text {
    error BadText();

    /// Printable ASCII without '"' and '\', between `min` and `max` bytes.
    function check(bytes memory s, uint256 min, uint256 max) internal pure {
        if (s.length < min || s.length > max) revert BadText();
        for (uint256 i = 0; i < s.length; ++i) {
            bytes1 ch = s[i];
            if (ch < 0x20 || ch > 0x7e || ch == '"' || ch == "\\") revert BadText();
        }
    }

    /// For trait names: also refuses any mention of "quantum". The collection writes the
    /// "Quantum history" trait itself, and a creator must not be able to add a look-alike.
    function checkTrait(bytes memory s, uint256 min, uint256 max) internal pure {
        check(s, min, max);
        bytes7 word = "quantum";
        for (uint256 i = 0; i + 7 <= s.length; ++i) {
            uint256 k;
            while (k < 7 && s[i + k] | 0x20 == word[k]) ++k;
            if (k == 7) revert BadText();
        }
    }
}
