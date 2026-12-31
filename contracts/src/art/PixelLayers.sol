// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/**
 * @title PixelLayers
 * @notice Format helpers for 32x32 palette-indexed pixel layers.
 *
 * A layer is run-length encoded as byte pairs (count, colorIndex), count 1..255, that
 * cover exactly 1024 pixels in row-major order. Colour index 0 is transparent; index i
 * (1-based) refers to palette entry i-1. A palette is 3 bytes (RGB) per colour.
 */
library PixelLayers {
    uint256 internal constant SIZE = 32;
    uint256 internal constant PIXELS = 1024;
    uint256 internal constant MAX_PALETTE = 255;

    error BadLayer();

    /// Reverts unless `rle` is a well-formed layer for a palette of `paletteLen` colours.
    function validate(bytes memory rle, uint256 paletteLen) internal pure {
        if (rle.length == 0 || rle.length % 2 != 0) revert BadLayer();
        uint256 total;
        for (uint256 i = 0; i < rle.length; i += 2) {
            uint256 count = uint8(rle[i]);
            uint256 color = uint8(rle[i + 1]);
            if (count == 0 || color > paletteLen) revert BadLayer();
            total += count;
        }
        if (total != PIXELS) revert BadLayer();
    }
}
