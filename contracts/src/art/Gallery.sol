// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Art} from "./Art.sol";
import {PixelRenderer} from "./PixelRenderer.sol";
import {SSTORE2} from "./SSTORE2.sol";
import {Text} from "./Text.sol";

/**
 * @title Gallery
 * @notice Finished images, stored whole on X Layer, for collections that are not made of layers.
 *
 * One contract serves every collection. A creator adds pieces to their own collection until it
 * is sealed; after that nothing here can change. A piece is an image with a name, traits and a
 * number of copies: one copy each makes a set of one-of-ones, one piece with many copies makes
 * an edition, and anything between works too.
 *
 * At X Layer's gas price a megabyte costs about half a dollar, so there is no reason to leave
 * the art on a server that may one day be gone.
 */
contract Gallery is Art {
    using Strings for uint256;

    struct NewPiece {
        string name; // empty: the token is called after the collection
        string[] traits;
        string[] values;
        uint32 copies;
        bytes image; // PNG, JPEG, GIF or WebP, or its beginning; see addPart
    }

    struct Stored {
        address label; // abi.encode(name, traits, values)
        uint32 upTo; // copies of this piece and all before it
        address[] parts;
    }

    struct Label {
        string name;
        string[] traits;
        string[] values;
        uint32 copies;
    }

    /// About 120 KB. Wallets and nodes stop a read at 50M gas or less; a full image needs under 30M.
    uint256 public constant MAX_PARTS = 5;
    uint256 internal constant MAX_TRAITS = 24;

    PixelRenderer public immutable renderer;
    mapping(address => Stored[]) private _pieces;

    constructor(PixelRenderer renderer_) {
        renderer = renderer_;
    }

    /// @notice Adds pieces to `collection`, in order.
    function add(address collection, NewPiece[] calldata pieces) external setup(collection) {
        Stored[] storage all = _pieces[collection];
        uint256 upTo = total(collection);
        for (uint256 i = 0; i < pieces.length; ++i) {
            NewPiece calldata p = pieces[i];
            if (p.copies == 0 || p.traits.length != p.values.length || p.traits.length > MAX_TRAITS) revert BadArt();
            if (bytes(_mime(p.image)).length == 0) revert BadArt();
            Text.check(bytes(p.name), 0, 64);
            for (uint256 k = 0; k < p.traits.length; ++k) {
                Text.checkTrait(bytes(p.traits[k]), 1, 32);
                Text.check(bytes(p.values[k]), 1, 64);
            }
            upTo += p.copies;
            if (upTo > type(uint32).max) revert BadArt();
            Stored storage s = all.push();
            s.label = SSTORE2.write(abi.encode(p.name, p.traits, p.values));
            s.upTo = uint32(upTo);
            s.parts.push(SSTORE2.write(p.image));
        }
    }

    /// @notice Continues the image of the last piece: contract code holds 24 KB at most.
    function addPart(address collection, bytes calldata data) external setup(collection) {
        Stored[] storage all = _pieces[collection];
        if (all.length == 0 || data.length == 0) revert BadArt();
        address[] storage parts = all[all.length - 1].parts;
        if (parts.length == MAX_PARTS) revert BadArt();
        parts.push(SSTORE2.write(data));
    }

    // ---------------------------------------------------------------- views

    function count(address collection) external view returns (uint256) {
        return _pieces[collection].length;
    }

    /// @notice Copies of all pieces together: the supply this art is made for.
    function total(address collection) public view returns (uint256) {
        Stored[] storage all = _pieces[collection];
        return all.length == 0 ? 0 : all[all.length - 1].upTo;
    }

    /// @notice Which piece copy number `slot` (from 0) belongs to.
    function pieceAt(address collection, uint256 slot) public view returns (uint256 low) {
        Stored[] storage all = _pieces[collection];
        uint256 high = all.length;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (all[mid].upTo > slot) high = mid;
            else low = mid + 1;
        }
        if (low == all.length) revert BadArt();
    }

    /// @notice Number of parts of piece `i`'s image, so a caller can resume an upload.
    function partCount(address collection, uint256 i) external view returns (uint256) {
        return _pieces[collection][i].parts.length;
    }

    /// @notice Name, traits and copies of pieces `from` up to, not including, `to`.
    function labels(address collection, uint256 from, uint256 to) external view returns (Label[] memory out) {
        Stored[] storage all = _pieces[collection];
        if (to > all.length) to = all.length;
        if (from >= to) return out;
        out = new Label[](to - from);
        for (uint256 i = from; i < to; ++i) {
            (string memory name, string[] memory traits, string[] memory values) = _label(all[i]);
            out[i - from] = Label(name, traits, values, all[i].upTo - (i == 0 ? 0 : all[i - 1].upTo));
        }
    }

    function image(address collection, uint256 i) public view returns (bytes memory out) {
        address[] storage parts = _pieces[collection][i].parts;
        address[] memory list = parts;
        out = SSTORE2.readAll(list);
    }

    function imageURI(address collection, uint256 i) public view returns (string memory) {
        bytes memory data = image(collection, i);
        return string.concat("data:", _mime(data), ";base64,", Base64.encode(data));
    }

    function isReady(address collection, uint256 supply) external view override returns (bool) {
        return total(collection) == supply;
    }

    function cover(address collection) external view override returns (string memory) {
        return imageURI(collection, 0);
    }

    function tokenURI(address collection, Token calldata t) external view override returns (string memory) {
        uint256 i = pieceAt(collection, t.slot);
        Stored[] storage all = _pieces[collection];
        (string memory name, string[] memory traits, string[] memory values) = _label(all[i]);
        uint256 copies = all[i].upTo - (i == 0 ? 0 : all[i - 1].upTo);
        // A one-of-one keeps its own name. Copies of the same piece need a number to tell them apart.
        bool unnamed = bytes(name).length == 0;
        if (unnamed) name = t.collection;
        if (unnamed || copies != 1) name = string.concat(name, " #", t.id.toString());
        bytes memory attrs;
        for (uint256 k = 0; k < traits.length; ++k) {
            attrs = abi.encodePacked(attrs, '{"trait_type":"', traits[k], '","value":"', values[k], '"},');
        }
        return renderer.json(name, t.description, imageURI(collection, i), bytes.concat(attrs, _history(t.history)));
    }

    function _label(Stored storage s) private view returns (string memory, string[] memory, string[] memory) {
        return abi.decode(SSTORE2.read(s.label), (string, string[], string[]));
    }

    /// The type from the first bytes, or "" for anything a browser should not be handed as an image.
    function _mime(bytes memory d) private pure returns (string memory) {
        if (d.length < 12) return "";
        bytes12 head = bytes12(d);
        if (bytes4(head) == 0x89504e47) return "image/png";
        if (bytes3(head) == 0xffd8ff) return "image/jpeg";
        if (bytes4(head) == 0x47494638) return "image/gif";
        if (bytes4(head) == 0x52494646 && bytes4(head << 64) == 0x57454250) return "image/webp";
        return "";
    }
}
