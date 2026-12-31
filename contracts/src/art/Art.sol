// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IArtOwner {
    function creator() external view returns (address);
    function isSealed() external view returns (bool);
}

/**
 * @title Art
 * @notice Where a collection's art comes from. One contract of each kind serves every collection;
 *         only a collection's creator can write to its part, and only until it is sealed.
 */
abstract contract Art {
    struct Token {
        string collection; // its name
        string description;
        uint256 id;
        bytes32 seed;
        uint256 slot; // which copy of the art it was dealt, from 0
        bool unbroken;
    }

    error NotCreator();
    error IsSealed();
    error BadArt();

    modifier setup(address collection) {
        if (IArtOwner(collection).creator() != msg.sender) revert NotCreator();
        if (IArtOwner(collection).isSealed()) revert IsSealed();
        _;
    }

    /// @notice True once the art is complete enough for `supply` tokens.
    function isReady(address collection, uint256 supply) external view virtual returns (bool);

    /// @notice ERC-721 metadata of a token.
    function tokenURI(address collection, Token calldata t) external view virtual returns (string memory);

    /// @notice One picture for the whole collection, or "" if there is none on chain.
    function cover(address collection) external view virtual returns (string memory);

    function _history(bool unbroken) internal pure returns (bytes memory) {
        return abi.encodePacked('{"trait_type":"Quantum history","value":"', unbroken ? "Unbroken" : "Broken", '"}');
    }
}
