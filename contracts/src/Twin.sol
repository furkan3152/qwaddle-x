// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC721Metadata} from "@openzeppelin/contracts/token/ERC721/extensions/IERC721Metadata.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/**
 * @title Twin
 * @notice The other half of the heist: the same penguin, kept in the ordinary wallet whose private
 *         key is published. That key really takes it, every time. So that the next visitor can
 *         try too, it goes back to the wallet in the same transaction.
 *
 * It shows what the key is worth where a key is enough. It has no other use and no value.
 */
contract Twin is ERC721 {
    uint256 public constant ID = 1;

    address public immutable wallet;
    IERC721Metadata public immutable original;
    uint256 public immutable originalId;
    /// How many times it was taken out of the wallet.
    uint256 public taken;

    event Taken(address indexed to, uint256 times);

    error BadSignature();

    constructor(address wallet_, IERC721Metadata original_, uint256 originalId_) ERC721("Twin of the heist's penguin", "TWIN") {
        wallet = wallet_;
        original = original_;
        originalId = originalId_;
        _mint(wallet_, ID);
    }

    /// @notice Takes the twin to `to` with a message signed by the wallet's ordinary key, so a thief
    ///         needs no gas of their own. A plain `transferFrom` sent from the wallet works as well.
    function take(address to, bytes calldata signature) external {
        if (ECDSA.recover(takeDigest(to), signature) != wallet) revert BadSignature();
        _transfer(wallet, to, ID);
    }

    function takeDigest(address to) public view returns (bytes32) {
        return MessageHashUtils.toEthSignedMessageHash(keccak256(abi.encode("Take the twin", block.chainid, address(this), to)));
    }

    /// Lets it go, writes that down, and brings it back.
    function _update(address to, uint256 id, address auth) internal override returns (address from) {
        from = super._update(to, id, auth);
        if (from == address(0) || to == wallet) return from;
        emit Taken(to, ++taken);
        super._update(wallet, id, address(0));
    }

    /// The same picture as the penguin in the Nest.
    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return original.tokenURI(originalId);
    }
}
