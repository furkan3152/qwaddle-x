// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/**
 * @title SSTORE2
 * @notice Stores immutable bytes as contract code: much cheaper than storage slots for
 *         kilobytes of data. The deployed code is a STOP byte followed by the data, so it
 *         can never be called.
 */
library SSTORE2 {
    error WriteFailed();

    function write(bytes memory data) internal returns (address pointer) {
        // 0x61 LLLL 80 600a 3d 39 3d f3 | 00 | data
        bytes memory code = abi.encodePacked(hex"61", uint16(data.length + 1), hex"80600a3d393df300", data);
        assembly ("memory-safe") {
            pointer := create(0, add(code, 32), mload(code))
        }
        if (pointer == address(0)) revert WriteFailed();
    }

    function read(address pointer) internal view returns (bytes memory data) {
        uint256 size = pointer.code.length;
        if (size == 0) return data;
        data = new bytes(size - 1);
        assembly ("memory-safe") {
            extcodecopy(pointer, add(data, 32), 1, sub(size, 1))
        }
    }
}
