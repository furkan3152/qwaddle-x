// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {NestFactory} from "./pq/NestFactory.sol";
import {Art} from "./art/Art.sol";
import {Collection} from "./nft/Collection.sol";
import {Market} from "./market/Market.sol";
import {IAccountRegistry, IEoaPolicy, XLayerAccounts} from "./pq/XLayerAccounts.sol";

/**
 * @title Qwaddle
 * @notice The hub: says who is quantum-safe, launches collections, and keeps the activity log
 *         the site reads (X Layer's public RPC serves only 100 blocks of events at a time).
 *
 * It has no owner. Fees go to `treasury`, fixed at deployment; ours is itself a Nest, so
 * not even Qwaddle's own income can be moved with an ordinary key.
 */
contract Qwaddle is XLayerAccounts {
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
        Art.History history;
        address from;
        uint96 price;
        address to;
        uint48 blockNumber; // where to find the transaction, and in it the signature
    }

    uint256 public constant MINT_FEE_BPS = 250;
    uint256 public constant SALE_FEE_BPS = 100;
    uint256 public constant MAX_ROYALTY_BPS = 1000;

    NestFactory public immutable nests;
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

    constructor(
        NestFactory nests_,
        IEoaPolicy policy_,
        IAccountRegistry registry_,
        address validatorA_,
        address validatorB_,
        address badge_,
        address treasury_,
        address implementation_
    ) XLayerAccounts(policy_, registry_, validatorA_, validatorB_) {
        nests = nests_;
        badge = badge_;
        treasury = treasury_;
        collectionImplementation = implementation_;
        market = new Market(this);
    }

    // -------------------------------------------------------- who is safe

    /// @notice True for a Nest, an official X Layer post-quantum account, or an ordinary wallet that
    ///         switched its old key off. The last two can change, so this is asked every time, and
    ///         they are not proven the way a Nest is: see XLayerAccounts.
    function isQuantumSafe(address who) public view returns (bool) {
        return nests.isNest(who) || isOfficialAccount(who) || hasUpgradedWallet(who);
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
    function record(Kind kind, address collection, uint256 tokenId, Art.History history, address from, address to, uint256 price)
        external
    {
        if (!isCollection[msg.sender] && msg.sender != address(market)) revert NotWriter();
        _log.push(
            Entry({
                kind: kind,
                time: uint40(block.timestamp),
                collection: collection,
                tokenId: uint32(tokenId),
                history: history,
                from: from,
                price: uint96(price),
                to: to,
                blockNumber: uint48(block.number)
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
