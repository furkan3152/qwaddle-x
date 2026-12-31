// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {ERC721Holder} from "@openzeppelin/contracts/token/ERC721/utils/ERC721Holder.sol";
import {XLayerPQ} from "./XLayerPQ.sol";

/**
 * @title Nest
 * @notice An account on X Layer that only post-quantum keys can move.
 *
 * A Nest holds NFTs, tokens and OKB like any wallet, but it has no ECDSA key: there is no
 * owner address, no admin, no upgrade and no pause. It obeys two keys of two unrelated kinds:
 *
 * - the main key, ML-DSA-65 (lattices): signs everything the Nest does;
 * - the recovery key, SLH-DSA-SHA2-128s (hashes only): can replace a lost main key after
 *   RECOVERY_DELAY, during which the main key can cancel. It can do nothing else.
 *
 * If one family is ever broken, the other still stands. Both are checked by X Layer itself,
 * through its native precompiles.
 *
 * Whoever sends the transaction only pays the gas. An ordinary wallet, a relayer or a
 * stranger can submit a signed operation, and none of them can change a byte of it.
 *
 * Each Nest is a minimal clone made by NestFactory. Its address commits to the first pair of
 * keys, so nobody else can ever deploy something different at that address.
 */
contract Nest is ERC721Holder {
    struct Call {
        address to;
        uint256 value;
        bytes data;
    }

    uint256 public constant RECOVERY_DELAY = 2 days;

    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant CALL_TYPEHASH = keccak256("Call(address to,uint256 value,bytes data)");
    bytes32 private constant EXECUTE_TYPEHASH =
        keccak256("Execute(Call[] calls,uint256 nonce,uint256 deadline)Call(address to,uint256 value,bytes data)");
    bytes32 private constant RECOVER_TYPEHASH = keccak256("Recover(bytes32 newMainKey,uint256 recoveryNonce)");
    bytes32 private constant MESSAGE_TYPEHASH = keccak256("Message(bytes32 hash)");

    /// Replacement keys. Zero until changed: the keys then come from the clone's own code.
    bytes32 private _mainKey;
    bytes32 private _recoveryKey;

    uint256 public nonce;
    uint256 public recoveryNonce;
    bytes32 public pendingMainKey;
    uint256 public recoveryReadyAt;

    event Executed(uint256 indexed nonce, uint256 calls);
    event MainKeyChanged(bytes32 indexed mainKey);
    event RecoveryKeyChanged(bytes32 indexed recoveryKey);
    event RecoveryStarted(bytes32 indexed newMainKey, uint256 readyAt);
    event RecoveryCleared();

    error BadSignature();
    error Expired();
    error OnlySelf();
    error BadKey();
    error NoRecovery();
    error TooEarly();

    modifier onlySelf() {
        if (msg.sender != address(this)) revert OnlySelf();
        _;
    }

    receive() external payable {}

    // ---------------------------------------------------------------- acting

    /// @notice Runs `calls` in order, all or nothing, if the main key signed exactly this batch
    ///         for this Nest, this chain, this nonce and this deadline.
    /// @dev If a call fails everything reverts, nonce included, so the same signature stays
    ///      usable until its deadline. Clients keep deadlines short.
    function execute(Call[] calldata calls, uint256 deadline, bytes calldata pk, bytes calldata sig)
        external
        payable
        returns (bytes[] memory results)
    {
        if (block.timestamp > deadline) revert Expired();
        uint256 n = nonce;
        if (!_signedByMain(executeDigest(calls, n, deadline), pk, sig)) revert BadSignature();
        nonce = n + 1;
        results = new bytes[](calls.length);
        for (uint256 i = 0; i < calls.length; ++i) {
            (bool ok, bytes memory ret) = calls[i].to.call{value: calls[i].value}(calls[i].data);
            if (!ok) {
                assembly ("memory-safe") {
                    revert(add(ret, 32), mload(ret))
                }
            }
            results[i] = ret;
        }
        emit Executed(n, calls.length);
    }

    /// @notice Replaces the main key. Only through a signed execute(). Ends a pending recovery.
    function setMainKey(bytes32 newKey) external onlySelf {
        _setMainKey(newKey);
    }

    /// @notice Replaces the recovery key. Only through a signed execute(). Ends a pending recovery.
    function setRecoveryKey(bytes32 newKey) external onlySelf {
        if (newKey == 0) revert BadKey();
        _recoveryKey = newKey;
        _clearRecovery();
        emit RecoveryKeyChanged(newKey);
    }

    // -------------------------------------------------------------- recovery

    /// @notice Starts replacing a lost main key. Needs the hash-based recovery key.
    function startRecovery(bytes32 newMainKey, bytes calldata sig) external {
        if (newMainKey == 0) revert BadKey();
        uint256 n = recoveryNonce;
        if (!XLayerPQ.verifySLHDSA(recoveryKey(), sig, recoverDigest(newMainKey, n))) revert BadSignature();
        recoveryNonce = n + 1;
        pendingMainKey = newMainKey;
        recoveryReadyAt = block.timestamp + RECOVERY_DELAY;
        emit RecoveryStarted(newMainKey, recoveryReadyAt);
    }

    /// @notice The main key stops a recovery it did not ask for. Only through a signed execute().
    function cancelRecovery() external onlySelf {
        if (pendingMainKey == 0) revert NoRecovery();
        _clearRecovery();
    }

    /// @notice Completes a recovery once the delay has passed. Anyone may send it.
    function finishRecovery() external {
        bytes32 k = pendingMainKey;
        if (k == 0) revert NoRecovery();
        if (block.timestamp < recoveryReadyAt) revert TooEarly();
        _setMainKey(k);
    }

    // ----------------------------------------------------------------- views

    /// @notice keccak256 of the ML-DSA-65 public key that controls this Nest.
    function mainKey() public view returns (bytes32 k) {
        k = _mainKey;
        if (k == 0) (k,) = abi.decode(Clones.fetchCloneArgs(address(this)), (bytes32, bytes32));
    }

    /// @notice The SLH-DSA-SHA2-128s public key that can recover this Nest.
    function recoveryKey() public view returns (bytes32 k) {
        k = _recoveryKey;
        if (k == 0) (, k) = abi.decode(Clones.fetchCloneArgs(address(this)), (bytes32, bytes32));
    }

    /// @notice What the main key signs to run `calls`: EIP-712, bound to this chain and this Nest.
    function executeDigest(Call[] calldata calls, uint256 nonce_, uint256 deadline) public view returns (bytes32) {
        bytes32[] memory h = new bytes32[](calls.length);
        for (uint256 i = 0; i < calls.length; ++i) {
            h[i] = keccak256(abi.encode(CALL_TYPEHASH, calls[i].to, calls[i].value, keccak256(calls[i].data)));
        }
        return _typed(keccak256(abi.encode(EXECUTE_TYPEHASH, keccak256(abi.encodePacked(h)), nonce_, deadline)));
    }

    /// @notice What the recovery key signs to propose `newMainKey`.
    function recoverDigest(bytes32 newMainKey, uint256 nonce_) public view returns (bytes32) {
        return _typed(keccak256(abi.encode(RECOVER_TYPEHASH, newMainKey, nonce_)));
    }

    /// @notice What the main key signs so that this Nest approves `hash` through ERC-1271.
    function messageDigest(bytes32 hash) public view returns (bytes32) {
        return _typed(keccak256(abi.encode(MESSAGE_TYPEHASH, hash)));
    }

    /// @notice ERC-1271. `signature` is pk(1952) || sig(3309).
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        if (signature.length != XLayerPQ.ML_DSA_PK + XLayerPQ.ML_DSA_SIG) return 0xffffffff;
        bool ok = _signedByMain(
            messageDigest(hash), signature[:XLayerPQ.ML_DSA_PK], signature[XLayerPQ.ML_DSA_PK:]
        );
        return ok ? this.isValidSignature.selector : bytes4(0xffffffff);
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x01ffc9a7 || id == 0x150b7a02 || id == 0x4e2312e0 || id == 0x1626ba7e;
    }

    // -------------------------------------------------------------- internal

    function _signedByMain(bytes32 digest, bytes calldata pk, bytes calldata sig) private view returns (bool) {
        return keccak256(pk) == mainKey() && XLayerPQ.verifyMLDSA(pk, sig, digest);
    }

    function _setMainKey(bytes32 newKey) private {
        if (newKey == 0) revert BadKey();
        _mainKey = newKey;
        ++recoveryNonce; // a recovery signed before this change is void
        _clearRecovery();
        emit MainKeyChanged(newKey);
    }

    function _clearRecovery() private {
        if (pendingMainKey != 0) {
            pendingMainKey = 0;
            recoveryReadyAt = 0;
            emit RecoveryCleared();
        }
    }

    function _typed(bytes32 structHash) private view returns (bytes32) {
        bytes32 domain = keccak256(
            abi.encode(DOMAIN_TYPEHASH, keccak256("Qwaddle Nest"), keccak256("1"), block.chainid, address(this))
        );
        return keccak256(abi.encodePacked(hex"1901", domain, structHash));
    }
}
