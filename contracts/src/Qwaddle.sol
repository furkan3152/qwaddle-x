// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {NestFactory} from "./pq/NestFactory.sol";
import {Collection} from "./nft/Collection.sol";
import {Market} from "./market/Market.sol";

/// X Layer's own record of wallets that switched off their old (ECDSA) key.
interface IEoaPolicy {
    function isEoaSignDisabled(address account) external view returns (bool);
}

/**
 * @title Qwaddle
 * @notice The hub: says who is quantum-safe, launches collections, and keeps the activity log
 *         the site reads (X Layer's public RPC serves only 100 blocks of events at a time).
 *
 * It has no owner. Fees go to `treasury`, fixed at deployment; ours is itself a Nest, so
 * not even Qwaddle's own income can be moved with an ordinary key.
 */
contract Qwaddle {
    enum Kind {
        Mint,
        Transfer,
        List,
        Cancel,
        Sale
    }

    struct Entry {
        Kind kind;
        uint40 time;
        address collection;
        uint32 tokenId;
        bool unbroken;
        address from;
        uint96 price;
        address to;
    }

    uint256 public constant MINT_FEE_BPS = 250;
    uint256 public constant SALE_FEE_BPS = 100;
    uint256 public constant MAX_ROYALTY_BPS = 1000;

    NestFactory public immutable nests;
    IEoaPolicy public immutable policy;
    /// X Layer's post-quantum badge (PQSBT). Zero where it does not exist (testnet).
    address public immutable badge;
    address public immutable treasury;
    address public immutable collectionImplementation;
    Market public immutable market;

    address[] private _collections;
    mapping(address => bool) public isCollection;
    Entry[] private _log;

    uint256 public mints;
    uint256 public sales;
    uint256 public volume;

    event CollectionCreated(address indexed collection, address indexed creator, string name);

    error NotQuantumSafe();
    error NotWriter();

    constructor(NestFactory nests_, IEoaPolicy policy_, address badge_, address treasury_, address implementation_) {
        nests = nests_;
        policy = policy_;
        badge = badge_;
        treasury = treasury_;
        collectionImplementation = implementation_;
        market = new Market(this);
    }

    // -------------------------------------------------------- who is safe

    /// @notice True if no ECDSA key can move what `who` holds: a Nest, or a wallet that has
    ///         switched off its old key in X Layer's EoaPolicy.
    function isQuantumSafe(address who) public view returns (bool) {
        return nests.isNest(who) || hasUpgradedWallet(who);
    }

    /// @notice True while `who` has its old key switched off. Owners can switch it back on, so this
    ///         is asked every time, never remembered.
    function hasUpgradedWallet(address who) public view returns (bool) {
        // Upgraded wallets are ordinary addresses that delegate through EIP-7702. A contract that got
        // itself onto the list would prove nothing about who controls it.
        bytes memory code = who.code;
        return code.length == 23 && bytes3(code) == 0xef0100 && policy.isEoaSignDisabled(who);
    }

    /// @notice True if `who` holds X Layer's post-quantum badge. It says the owner took part, not
    ///         that the old key is off, so it opens a door early and proves nothing else.
    function hasBadge(address who) public view returns (bool) {
        if (badge == address(0)) return false;
        (bool ok, bytes memory r) = badge.staticcall(abi.encodeWithSignature("balanceOf(address)", who));
        return ok && r.length >= 32 && abi.decode(r, (uint256)) != 0;
    }

    // ---------------------------------------------------------- launchpad

    /// @notice Opens a collection. Only a quantum-safe account can, so its setup, schedule and
    ///         income are never behind an ordinary key.
    function createCollection(Collection.Config calldata c) external returns (address at) {
        if (!isQuantumSafe(msg.sender)) revert NotQuantumSafe();
        at = Clones.clone(collectionImplementation);
        isCollection[at] = true;
        _collections.push(at);
        Collection(at).initialize(this, msg.sender, c);
        emit CollectionCreated(at, msg.sender, c.name);
    }

    function collectionCount() external view returns (uint256) {
        return _collections.length;
    }

    /// @notice Collections, newest first.
    function collections(uint256 offset, uint256 limit) external view returns (address[] memory out) {
        uint256 n = _page(_collections.length, offset, limit);
        out = new address[](n);
        for (uint256 i = 0; i < n; ++i) {
            out[i] = _collections[_collections.length - 1 - offset - i];
        }
    }

    // ----------------------------------------------------------- activity

    /// @dev Written by our collections and the market as part of the action itself.
    function record(Kind kind, address collection, uint256 tokenId, bool unbroken, address from, address to, uint256 price)
        external
    {
        if (!isCollection[msg.sender] && msg.sender != address(market)) revert NotWriter();
        _log.push(
            Entry({
                kind: kind,
                time: uint40(block.timestamp),
                collection: collection,
                tokenId: uint32(tokenId),
                unbroken: unbroken,
                from: from,
                price: uint96(price),
                to: to
            })
        );
        if (kind == Kind.Mint) {
            ++mints;
        } else if (kind == Kind.Sale) {
            ++sales;
            volume += price;
        }
    }

    function activityCount() external view returns (uint256) {
        return _log.length;
    }

    /// @notice Activity, newest first.
    function activity(uint256 offset, uint256 limit) external view returns (Entry[] memory out) {
        uint256 n = _page(_log.length, offset, limit);
        out = new Entry[](n);
        for (uint256 i = 0; i < n; ++i) {
            out[i] = _log[_log.length - 1 - offset - i];
        }
    }

    function _page(uint256 total, uint256 offset, uint256 limit) private pure returns (uint256) {
        if (offset >= total) return 0;
        return total - offset < limit ? total - offset : limit;
    }
}
