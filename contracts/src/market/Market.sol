// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC2981} from "@openzeppelin/contracts/interfaces/IERC2981.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Art} from "../art/Art.sol";
import {Collection} from "../nft/Collection.sol";
import {Qwaddle} from "../Qwaddle.sol";

/**
 * @title Market
 * @notice Buy and sell Qwaddle NFTs for OKB. The market never holds an NFT: a listed NFT stays
 *         with its seller until the moment it is sold.
 *
 * Only a quantum-safe account can list, so every sale on Qwaddle was authorised by a
 * post-quantum signature. An ordinary wallet can pay, and choose which Nest receives.
 */
contract Market is ReentrancyGuard {
    struct Listing {
        address collection;
        uint96 price;
        address seller;
        uint32 tokenId;
        uint40 time;
        uint32 moves; // of the token when it was listed
    }

    /// A forgotten listing must not wake up years later at an old price.
    uint256 public constant LISTING_TIME = 60 days;

    Qwaddle public immutable qwaddle;
    uint256 public listingCount;
    mapping(uint256 => Listing) public listings;
    /// Live listing of a token, 0 if none. Check isLive before relying on it.
    mapping(address => mapping(uint256 => uint256)) public listingOf;
    /// OKB that could not be delivered, waiting for its owner.
    mapping(address => uint256) public owed;

    event Listed(uint256 indexed id, address indexed collection, uint256 indexed tokenId, address seller, uint256 price);
    event Cancelled(uint256 indexed id);
    /// A receiver refused its OKB; the amount waits in `owed`.
    event Owed(address indexed to, uint256 amount);
    event Sold(uint256 indexed id, address indexed buyer, address indexed to, uint256 price, uint256 royalty, uint256 fee);

    error NotQuantumSafe();
    error NotOwner();
    error NotOurs();
    error NotApproved();
    error BadPrice();
    error NotLive();
    error WrongPayment();
    error SendFailed();
    error BadReceiver();

    constructor(Qwaddle qwaddle_) {
        qwaddle = qwaddle_;
    }

    /// @notice Offers `tokenId` for `price` OKB, for 60 days. The NFT stays with the caller, who must
    ///         have approved this contract for it. Listing again replaces the earlier listing.
    function list(address collection, uint256 tokenId, uint256 price) external returns (uint256 id) {
        if (!qwaddle.isCollection(collection)) revert NotOurs();
        if (!qwaddle.isQuantumSafe(msg.sender)) revert NotQuantumSafe();
        if (IERC721(collection).ownerOf(tokenId) != msg.sender) revert NotOwner();
        if (!_approved(collection, tokenId, msg.sender)) revert NotApproved();
        if (price == 0 || price > type(uint96).max) revert BadPrice();
        uint256 old = listingOf[collection][tokenId];
        if (old != 0) {
            delete listings[old];
            emit Cancelled(old);
        }
        id = ++listingCount;
        listings[id] = Listing(collection, uint96(price), msg.sender, uint32(tokenId), uint40(block.timestamp), _moves(collection, tokenId));
        listingOf[collection][tokenId] = id;
        emit Listed(id, collection, tokenId, msg.sender, price);
        qwaddle.record(Qwaddle.Kind.List, collection, tokenId, _history(collection, tokenId), msg.sender, address(0), price);
    }

    /// @notice Takes the caller's own listing off the market.
    function cancel(uint256 id) external {
        Listing memory l = listings[id];
        if (l.seller != msg.sender) revert NotOwner();
        _close(id, l);
        emit Cancelled(id);
        qwaddle.record(Qwaddle.Kind.Cancel, l.collection, l.tokenId, _history(l.collection, l.tokenId), msg.sender, address(0), l.price);
    }

    /// @notice Buys listing `id` for `to`, normally the buyer's own Nest.
    function buy(uint256 id, address to) external payable nonReentrant {
        _buy(id, to);
    }

    /// @notice First purchase: opens the buyer's Nest, then buys into it, so the NFT never touches
    ///         an account an ordinary key controls.
    function buyIntoNewNest(uint256 id, bytes32 mainKey, bytes32 recoveryKey) external payable nonReentrant {
        _buy(id, address(qwaddle.nests().create(mainKey, recoveryKey)));
    }

    function _buy(uint256 id, address to) private {
        Listing memory l = listings[id];
        if (!isLive(id)) revert NotLive();
        if (msg.value != l.price) revert WrongPayment();
        // Selling to oneself would only inflate the volume, and this contract could never give an NFT back.
        if (to == l.seller || to == address(this)) revert BadReceiver();
        _close(id, l);

        IERC721(l.collection).transferFrom(l.seller, to, l.tokenId);

        uint256 fee = (msg.value * qwaddle.SALE_FEE_BPS()) / 10_000;
        (address creator, uint256 royalty) = IERC2981(l.collection).royaltyInfo(l.tokenId, msg.value);
        _pay(qwaddle.treasury(), fee);
        _pay(creator, royalty);
        _pay(l.seller, msg.value - fee - royalty);
        emit Sold(id, msg.sender, to, l.price, royalty, fee);
        qwaddle.record(
            Qwaddle.Kind.Sale, l.collection, l.tokenId, _history(l.collection, l.tokenId), l.seller, to, l.price
        );
    }

    /// @notice True while the listing can be bought: not sold or cancelled, the NFT has not moved
    ///         since (not even away and back), the approval still stands, and the seller is still
    ///         quantum-safe, so a buyer never receives an NFT that breaks on its way.
    function isLive(uint256 id) public view returns (bool) {
        Listing memory l = listings[id];
        return l.seller != address(0) && block.timestamp < l.time + LISTING_TIME && listingOf[l.collection][l.tokenId] == id
            && _moves(l.collection, l.tokenId) == l.moves && IERC721(l.collection).ownerOf(l.tokenId) == l.seller
            && _approved(l.collection, l.tokenId, l.seller) && qwaddle.isQuantumSafe(l.seller);
    }

    struct Offer {
        uint256 id;
        uint32 tokenId;
        uint96 price;
        address seller;
        uint40 time;
    }

    /// @notice What can be bought now among tokens `from`..`to` of a collection.
    function liveIn(address collection, uint256 from, uint256 to) external view returns (Offer[] memory out) {
        if (from > to) return out;
        out = new Offer[](to + 1 - from);
        uint256 n;
        for (uint256 i = from; i <= to; ++i) {
            uint256 id = listingOf[collection][i];
            if (id == 0 || !isLive(id)) continue;
            Listing memory l = listings[id];
            out[n++] = Offer(id, l.tokenId, l.price, l.seller, l.time);
        }
        assembly ("memory-safe") {
            mstore(out, n)
        }
    }

    /// @notice Sends the caller the OKB that could not be delivered to it, to an address it chooses.
    function withdrawOwed(address to) external nonReentrant {
        uint256 amount = owed[msg.sender];
        owed[msg.sender] = 0;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert SendFailed();
    }

    function _moves(address collection, uint256 tokenId) private view returns (uint32) {
        return uint32(Collection(collection).moves(tokenId));
    }

    function _history(address collection, uint256 tokenId) private view returns (Art.History) {
        return Collection(collection).historyOf(tokenId);
    }

    function _approved(address collection, uint256 tokenId, address owner) private view returns (bool) {
        return IERC721(collection).getApproved(tokenId) == address(this)
            || IERC721(collection).isApprovedForAll(owner, address(this));
    }

    function _close(uint256 id, Listing memory l) private {
        delete listings[id];
        if (listingOf[l.collection][l.tokenId] == id) delete listingOf[l.collection][l.tokenId];
    }

    /// A receiver that refuses OKB cannot block a sale: the amount waits in `owed`.
    function _pay(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount, gas: 100_000}("");
        if (!ok) {
            owed[to] += amount;
            emit Owed(to, amount);
        }
    }
}
