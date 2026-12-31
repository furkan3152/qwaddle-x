// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Art} from "./Art.sol";
import {PixelLayers} from "./PixelLayers.sol";
import {PixelRenderer} from "./PixelRenderer.sol";
import {SSTORE2} from "./SSTORE2.sol";
import {Text} from "./Text.sol";

/// @title Layers
/// @notice 32x32 pixel art put together from layers: each token's seed picks one trait of each.
contract Layers is Art {
    using Strings for uint256;

    struct Trait {
        string name;
        uint16 weight;
        address layer;
    }

    struct Category {
        string name;
        uint32 totalWeight;
        Trait[] traits;
    }

    uint256 internal constant MAX_CATEGORIES = 16;
    uint256 internal constant MAX_TRAITS = 64;

    PixelRenderer public immutable renderer;

    mapping(address => bytes) public paletteOf;
    mapping(address => Category[]) private _categories;

    constructor(PixelRenderer renderer_) {
        renderer = renderer_;
    }

    /// @notice The colours, 3 bytes each. Set once, before the first trait.
    function setPalette(address collection, bytes calldata rgb) external setup(collection) {
        if (paletteOf[collection].length != 0 || rgb.length == 0 || rgb.length % 3 != 0 || rgb.length > 3 * PixelLayers.MAX_PALETTE) {
            revert BadArt();
        }
        paletteOf[collection] = rgb;
    }

    /// @notice A new layer above the ones already there.
    function addCategory(address collection, string calldata name) external setup(collection) {
        if (_categories[collection].length == MAX_CATEGORIES) revert BadArt();
        Text.checkTrait(bytes(name), 1, 32);
        _categories[collection].push().name = name;
    }

    /// @notice Variants of layer `c`, each with its weight in the draw.
    function addTraits(address collection, uint256 c, string[] calldata names, uint16[] calldata weights, bytes[] calldata layers)
        external
        setup(collection)
    {
        uint256 colours = paletteOf[collection].length / 3;
        if (colours == 0 || names.length != weights.length || names.length != layers.length) revert BadArt();
        Category storage cat = _categories[collection][c];
        if (cat.traits.length + names.length > MAX_TRAITS) revert BadArt();
        for (uint256 i = 0; i < names.length; ++i) {
            Text.check(bytes(names[i]), 1, 32);
            if (weights[i] == 0) revert BadArt();
            PixelLayers.validate(layers[i], colours);
            cat.traits.push(Trait(names[i], weights[i], SSTORE2.write(layers[i])));
            cat.totalWeight += weights[i];
        }
    }

    // ---------------------------------------------------------------- views

    function isReady(address collection, uint256) external view override returns (bool) {
        Category[] storage all = _categories[collection];
        for (uint256 i = 0; i < all.length; ++i) {
            if (all[i].traits.length == 0) return false;
        }
        return all.length != 0;
    }

    function categoryCount(address collection) external view returns (uint256) {
        return _categories[collection].length;
    }

    function category(address collection, uint256 c) external view returns (Category memory) {
        return _categories[collection][c];
    }

    function layer(address collection, uint256 c, uint256 t) external view returns (bytes memory) {
        return SSTORE2.read(_categories[collection][c].traits[t].layer);
    }

    /// @notice Trait index per category for a token with this seed.
    function traitsOf(address collection, bytes32 seed) public view returns (uint256[] memory idx) {
        Category[] storage all = _categories[collection];
        idx = new uint256[](all.length);
        for (uint256 c = 0; c < idx.length; ++c) {
            Category storage cat = all[c];
            uint256 r = uint256(keccak256(abi.encode(seed, c))) % cat.totalWeight;
            uint256 t;
            while (r >= cat.traits[t].weight) {
                r -= cat.traits[t].weight;
                ++t;
            }
            idx[c] = t;
        }
    }

    function tokenURI(address collection, Token calldata t) external view override returns (string memory) {
        uint256[] memory idx = traitsOf(collection, t.seed);
        bytes memory attrs;
        for (uint256 c = 0; c < idx.length; ++c) {
            Category storage cat = _categories[collection][c];
            attrs = abi.encodePacked(attrs, '{"trait_type":"', cat.name, '","value":"', cat.traits[idx[c]].name, '"},');
        }
        return renderer.json(
            string.concat(t.collection, " #", t.id.toString()), t.description, _picture(collection, idx), bytes.concat(attrs, _history(t.unbroken))
        );
    }

    /// The first trait of every layer.
    function cover(address collection) external view override returns (string memory) {
        return _picture(collection, new uint256[](_categories[collection].length));
    }

    function _picture(address collection, uint256[] memory idx) private view returns (string memory) {
        bytes[] memory layers = new bytes[](idx.length);
        for (uint256 c = 0; c < idx.length; ++c) {
            layers[c] = SSTORE2.read(_categories[collection][c].traits[idx[c]].layer);
        }
        return renderer.picture(layers, paletteOf[collection]);
    }
}
