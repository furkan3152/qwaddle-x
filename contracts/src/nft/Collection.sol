// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC2981} from "@openzeppelin/contracts/interfaces/IERC2981.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Qwaddle} from "../Qwaddle.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Art} from "../art/Art.sol";
import {SSTORE2} from "../art/SSTORE2.sol";
import {Text} from "../art/Text.sol";

/**
 * @title Collection
 * @notice An NFT collection minted only into quantum-safe accounts, with its art on X Layer.
 *
 * The art comes from one of three contracts: Layers combines 32x32 pixel layers at random,
 * Gallery keeps finished images on chain, Remote points to metadata that already lives on IPFS.
 * Once the collection is sealed its art cannot change.
 *
 * Every token carries its quantum history. Unbroken: only Nests ever held or moved it. Trusted: one
 * of X Layer's own post-quantum accounts did too. Broken: something an ordinary key can control did.
 * It only ever gets worse. An ordinary ERC-721 otherwise: owners may send it anywhere, and that
 * choice is what the mark records.
 */
contract Collection is ERC721, IERC2981 {
    struct Config {
        string name;
        string symbol;
        string description;
        string link; // https address of the creator's own page, or empty
        uint8 art; // 0 Layers, 1 Gallery, 2 Remote
        bool shuffled; // Gallery and Remote: hand the art out in random order
        uint32 maxSupply;
        uint32 reserve; // free tokens for the creator, at most 10% of maxSupply
        uint16 royaltyBps;
        address payout; // receives mint income and royalties
        Terms terms;
    }

    /// Who may mint, from when, for how much. The creator can change these at any time; a minter
    /// always sends the exact price, so a change in flight can stop a mint but not overcharge it.
    struct Terms {
        bytes32 passRoot; // Merkle root of the addresses that hold a mint pass
        uint40 passStart;
        uint40 badgeStart; // for PQSBT holders
        uint40 publicStart;
        uint32 perAccount;
        uint96 earlyPrice; // for everyone who comes through one of the first two doors
        uint96 publicPrice;
    }

    /**
     * A mint pass belongs to an ordinary address: a token holder in a snapshot, the one-time
     * key inside an invite code, or an account holding X Layer's PQSBT (no proof needed). That
     * address signs which account may use it, so a pass seen in the mempool is useless to
     * anyone else, and the signature can do nothing but let that account mint. A post-quantum
     * account that holds the pass itself signs nothing. Each pass works once.
     */
    struct Pass {
        address holder;
        bytes32[] proof;
        bytes signature;
    }

    uint256 public constant MAX_SUPPLY = 10_000;
    /// EIP-2935: X Layer keeps the last 8191 block hashes (over two hours) in this contract.
    address internal constant HASH_HISTORY = 0x0000F90827F1C53a10cb7A02335B175320002935;
    uint256 internal constant HASH_WINDOW = 8191;

    Art public immutable layers;
    Art public immutable gallery;
    Art public immutable remote;

    Qwaddle public qwaddle;
    address public creator;
    address public payout;
    uint32 public maxSupply;
    uint32 public reserve;
    uint16 public royaltyBps;
    bool public isSealed;
    Art public art;
    bool public shuffled;
    uint32 public totalMinted;
    uint32 public reserveMinted;
    /// Tokens 1..revealed have their final art.
    uint32 public revealed;
    /// If nobody reveals for two hours, waiting tokens draw from a fresh block (see _settle).
    uint32 private _redrawUpTo;
    uint40 private _redrawBlock;

    Terms public terms;
    string private _name;
    string private _symbol;
    string public description;
    string public link;
    address[] private _lists; // pieces of the published pass list

    mapping(address => uint256) public mintedBy;
    mapping(address => bool) public passUsed;
    mapping(uint256 => uint256) private _drawBlock;
    mapping(uint256 => bytes32) private _seed;
    mapping(uint256 => Art.History) private _worst;
    uint256 private _slots; // copies of art to hand out, fixed at the seal
    mapping(uint256 => uint256) private _slot; // of a token, plus one
    mapping(uint256 => uint256) private _swapped; // the part of the deck that has moved, plus one
    /// How many times a token has changed hands. The market uses it to retire old listings.
    mapping(uint256 => uint256) public moves;

    event HistoryChanged(uint256 indexed tokenId, address indexed by, Art.History history);
    event Revealed(uint256 indexed tokenId, bytes32 seed);
    event Sealed();
    event TermsChanged(Terms terms);
    event SupplyReduced(uint256 maxSupply);

    error AlreadyInitialized();
    error BadConfig();
    error ArtNotReady();
    error NotCreator();
    error IsSealed();
    error NotSealed();
    error NotQuantumSafe();
    error NotOpen();
    error BadPass();
    error AccountLimit();
    error SoldOut();
    error WrongPayment();
    error PayoutFailed();
    error NotRevealed();

    modifier onlyCreator() {
        if (msg.sender != creator) revert NotCreator();
        _;
    }

    modifier setup() {
        if (msg.sender != creator) revert NotCreator();
        if (isSealed) revert IsSealed();
        _;
    }

    constructor(Art layers_, Art gallery_, Art remote_) ERC721("", "") {
        layers = layers_;
        gallery = gallery_;
        remote = remote_;
        creator = address(1); // the implementation itself can never be initialized
    }

    function initialize(Qwaddle qwaddle_, address creator_, Config calldata c) external {
        if (creator != address(0)) revert AlreadyInitialized();
        Text.check(bytes(c.name), 1, 48);
        Text.check(bytes(c.symbol), 1, 12);
        if (c.maxSupply == 0 || c.maxSupply > MAX_SUPPLY || uint256(c.reserve) * 10 > c.maxSupply) revert BadConfig();
        if (c.art > 2 || c.royaltyBps > qwaddle_.MAX_ROYALTY_BPS() || c.payout == address(0)) revert BadConfig();
        qwaddle = qwaddle_;
        creator = creator_;
        payout = c.payout;
        maxSupply = c.maxSupply;
        reserve = c.reserve;
        royaltyBps = c.royaltyBps;
        art = c.art == 0 ? layers : c.art == 1 ? gallery : remote;
        shuffled = c.shuffled;
        _setTerms(c.terms);
        _name = c.name;
        _symbol = c.symbol;
        _setAbout(c.description, c.link);
    }

    // -------------------------------------------------------------- creator

    /// @notice Freezes the art forever. Nothing can be minted before this.
    function seal() external setup {
        if (!art.isReady(address(this), maxSupply)) revert ArtNotReady();
        _slots = maxSupply;
        isSealed = true;
        emit Sealed();
    }

    /// @notice Opens and closes doors, sets prices and the limit per account.
    function setTerms(Terms calldata t) external onlyCreator {
        _setTerms(t);
    }

    function setAbout(string calldata description_, string calldata link_) external onlyCreator {
        _setAbout(description_, link_);
    }

    /// @notice Where mint income and royalties go from now on.
    function setPayout(address payout_) external onlyCreator {
        if (payout_ == address(0)) revert BadConfig();
        payout = payout_;
    }

    /// @notice Ends the mint early or makes it smaller. The supply can never grow. Whatever does not
    ///         fit any more is taken from the creator's own reserve, which stays within one in ten
    ///         of the new supply unless more was already minted.
    function reduceSupply(uint32 newMax) external onlyCreator {
        if (!isSealed || newMax >= maxSupply || newMax < totalMinted || newMax == 0) revert BadConfig();
        uint32 room = newMax - totalMinted;
        if (reserve - reserveMinted > room) reserve = reserveMinted + room;
        if (reserve > newMax / 10) reserve = reserveMinted > newMax / 10 ? reserveMinted : newMax / 10;
        maxSupply = newMax;
        emit SupplyReduced(newMax);
    }

    /// @notice Publishes the addresses behind `passRoot`, 20 bytes each and in the tree's input order,
    ///         so every holder can find their proof without anyone's server. Several calls add up. Not
    ///         checked here: a reader rebuilds the root and compares it with `passRoot`.
    function publishList(bytes calldata addresses) external onlyCreator {
        if (addresses.length == 0 || addresses.length % 20 != 0) revert BadConfig();
        _lists.push(SSTORE2.write(addresses));
    }

    /// @notice Starts the list over, for a new `passRoot`.
    function clearList() external onlyCreator {
        delete _lists;
    }

    function listParts() external view returns (uint256) {
        return _lists.length;
    }

    function listPart(uint256 i) external view returns (bytes memory) {
        return SSTORE2.read(_lists[i]);
    }

    /// @notice Free tokens for the creator, out of the public `reserve`.
    function mintReserve(uint256 quantity, address to) external onlyCreator {
        if (reserveMinted + quantity > reserve) revert SoldOut();
        reserveMinted += uint32(quantity);
        _mintTo(to, quantity, 0);
    }

    // ----------------------------------------------------------------- mint

    /// @notice Mints into the caller, which must be quantum-safe: for a Nest, that means an
    ///         ML-DSA-65 signature X Layer itself has just verified.
    function mint(uint256 quantity, Pass calldata pass) external payable {
        if (!qwaddle.isQuantumSafe(msg.sender)) revert NotQuantumSafe();
        uint256 price = _enter(pass);
        if (quantity == 0 || mintedBy[msg.sender] + quantity > terms.perAccount) revert AccountLimit();
        if (totalMinted + quantity > maxSupply - (reserve - reserveMinted)) revert SoldOut();
        if (msg.value != price * quantity) revert WrongPayment();
        mintedBy[msg.sender] += quantity;
        _mintTo(msg.sender, quantity, price);
        if (msg.value != 0) {
            uint256 fee = (msg.value * qwaddle.MINT_FEE_BPS()) / 10_000;
            (bool a,) = qwaddle.treasury().call{value: fee}("");
            (bool b,) = payout.call{value: msg.value - fee}("");
            if (!a || !b) revert PayoutFailed();
        }
    }

    /// Finds the door the caller may use and returns its price. A pass is used even when the public
    /// door is open, because its holder may pay less.
    function _enter(Pass calldata pass) private returns (uint256 price) {
        Terms memory t = terms;
        if (pass.holder == address(0)) {
            if (!_open(t.publicStart)) revert NotOpen();
            return t.publicPrice;
        }
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(pass.holder))));
        bool listed = _open(t.passStart) && MerkleProof.verifyCalldata(pass.proof, t.passRoot, leaf);
        if (!listed && !(_open(t.badgeStart) && qwaddle.hasBadge(pass.holder))) revert BadPass();
        if (passUsed[pass.holder]) revert BadPass();
        if (pass.holder != msg.sender && ECDSA.recover(passDigest(msg.sender), pass.signature) != pass.holder) revert BadPass();
        passUsed[pass.holder] = true;
        return t.earlyPrice;
    }

    /// @notice What a pass holder signs (as a personal message) to let `account` use the pass.
    function passDigest(address account) public view returns (bytes32) {
        return keccak256(
            abi.encodePacked(
                "\x19Ethereum Signed Message:\n32", keccak256(abi.encode("Qwaddle pass", block.chainid, address(this), account))
            )
        );
    }

    function _open(uint40 start) private view returns (bool) {
        return start != 0 && block.timestamp >= start;
    }

    function _mintTo(address to, uint256 quantity, uint256 unitPrice) private {
        if (!isSealed) revert NotSealed();
        Art.History h = _standing(to);
        if (h == Art.History.Broken) revert NotQuantumSafe();
        _settle(2);
        uint256 id = totalMinted;
        for (uint256 i = 0; i < quantity; ++i) {
            _drawBlock[++id] = block.number + 1;
            _mint(to, id);
            if (h != Art.History.Unbroken) _worst[id] = h;
            qwaddle.record(Qwaddle.Kind.Mint, address(this), id, h, address(0), to, unitPrice);
        }
        totalMinted = uint32(id);
    }

    // --------------------------------------------------------------- reveal

    /// @notice Fixes the art of up to `max` waiting tokens. Anyone may call it; mints also do.
    function reveal(uint256 max) external {
        _settle(max);
    }

    /// Art comes from the hash of the block after the mint, so no minter can know it in
    /// time to back out. (X Layer's sequencer, which builds that block, is the exception.) If a token
    /// waits past the hash window, all waiting tokens draw again from the next block.
    function _settle(uint256 max) private {
        uint256 id = revealed;
        uint256 last = totalMinted;
        uint256 stop = last - id < max ? last : id + max;
        while (id < stop) {
            uint256 b = drawBlockOf(id + 1);
            if (block.number <= b) break;
            bytes32 h = _hashOf(b);
            if (h == 0) {
                _redrawUpTo = uint32(last);
                _redrawBlock = uint40(block.number + 1);
                break;
            }
            ++id;
            bytes32 seed = keccak256(abi.encode(h, address(this), id));
            _seed[id] = seed;
            if (art != layers) _slot[id] = _deal(id, seed) + 1;
            emit Revealed(id, seed);
        }
        revealed = uint32(id);
    }

    /// Deals token `id` one copy of the art that nobody has yet: a shuffle, one card at a time.
    function _deal(uint256 id, bytes32 seed) private returns (uint256 slot) {
        if (!shuffled) return id - 1;
        uint256 last = _slots - id;
        uint256 pick = uint256(keccak256(abi.encode(seed, "slot"))) % (last + 1);
        slot = _swapped[pick] == 0 ? pick : _swapped[pick] - 1;
        if (pick != last) _swapped[pick] = _swapped[last] == 0 ? last + 1 : _swapped[last];
        delete _swapped[last];
    }

    function drawBlockOf(uint256 id) public view returns (uint256 b) {
        b = _drawBlock[id];
        if (id <= _redrawUpTo && _redrawBlock > b) b = _redrawBlock;
    }

    function _hashOf(uint256 b) private view returns (bytes32 h) {
        h = blockhash(b);
        if (h == 0 && block.number - b <= HASH_WINDOW) {
            (bool ok, bytes memory r) = HASH_HISTORY.staticcall(abi.encode(b));
            if (ok && r.length == 32) h = abi.decode(r, (bytes32));
        }
    }

    // ------------------------------------------------------ quantum history

    /// @notice The worst account that ever held or moved the token, its holder now included.
    function historyOf(uint256 tokenId) public view returns (Art.History) {
        address holder = _requireOwned(tokenId);
        return _worst[tokenId] == Art.History.Broken ? Art.History.Broken : _worse(_worst[tokenId], _standing(holder));
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = super._update(to, tokenId, auth);
        if (from == address(0)) return from;
        ++moves[tokenId];
        // A Nest counts only once it is deployed: before that nobody can tell what the address is.
        // Three parties count: who gives, who receives, and who presses the button. The giver may be
        // an upgraded wallet that switched its old key back on, and an approved operator may be an
        // ordinary wallet. The market only acts on a listing its quantum-safe seller made.
        address market = address(qwaddle.market());
        Art.History h = _worst[tokenId];
        if (h != Art.History.Broken) h = _worse(h, _worse(_standing(to), _standing(from)));
        if (h != Art.History.Broken && msg.sender != from && msg.sender != market) h = _worse(h, _standing(msg.sender));
        _note(tokenId, to, h);
        // The market writes its own entry for a sale.
        if (msg.sender != market) qwaddle.record(Qwaddle.Kind.Transfer, address(this), tokenId, h, from, to, 0);
    }

    /// @notice Anyone may report a token whose holder is not quantum-safe right now, for example an
    ///         upgraded wallet that switched its old key back on.
    function report(uint256 tokenId) external {
        _note(tokenId, _requireOwned(tokenId), historyOf(tokenId));
    }

    function _standing(address who) private view returns (Art.History) {
        if (qwaddle.nests().isNest(who)) return Art.History.Unbroken;
        return qwaddle.isQuantumSafe(who) ? Art.History.Trusted : Art.History.Broken;
    }

    function _worse(Art.History a, Art.History b) private pure returns (Art.History) {
        return a > b ? a : b;
    }

    function _note(uint256 tokenId, address by, Art.History h) private {
        if (_worst[tokenId] == h) return;
        _worst[tokenId] = h;
        emit HistoryChanged(tokenId, by, h);
    }

    // ---------------------------------------------------------------- views

    function name() public view override returns (string memory) {
        return _name;
    }

    function symbol() public view override returns (string memory) {
        return _symbol;
    }

    struct Token {
        address owner;
        uint32 moves;
        Art.History history; // as last written; historyOf also asks the holder again
        bytes32 seed; // 0 while the art waits for its block
        uint32 slot; // Gallery and Remote: which copy it was dealt, plus one
    }

    /// @notice Everything about tokens `from`..`to` in one call; the site draws them from this.
    function tokens(uint256 from, uint256 to) external view returns (Token[] memory out) {
        if (to > totalMinted) to = totalMinted;
        if (from == 0 || from > to) return out;
        out = new Token[](to + 1 - from);
        for (uint256 i = from; i <= to; ++i) {
            out[i - from] = Token(_ownerOf(i), uint32(moves[i]), _worst[i], _seed[i], uint32(_slot[i]));
        }
    }

    /// @notice Reverts while the token waits for its block.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        Art.History h = historyOf(tokenId);
        bytes32 seed = _seed[tokenId];
        if (seed == 0) revert NotRevealed();
        uint256 slot = art == layers ? 0 : _slot[tokenId] - 1;
        return art.tokenURI(address(this), Art.Token(_name, description, tokenId, seed, slot, h));
    }

    /// @notice Collection metadata.
    function contractURI() external view returns (string memory) {
        return string.concat(
            "data:application/json;base64,",
            Base64.encode(
                abi.encodePacked(
                    '{"name":"', _name, '","description":"', description, '","external_link":"', link, '","image":"', art.cover(address(this)), '"}'
                )
            )
        );
    }

    function royaltyInfo(uint256, uint256 salePrice) external view returns (address, uint256) {
        return (payout, (salePrice * royaltyBps) / 10_000);
    }

    function supportsInterface(bytes4 id) public view override(ERC721, IERC165) returns (bool) {
        return id == type(IERC2981).interfaceId || super.supportsInterface(id);
    }

    function _setTerms(Terms calldata t) private {
        if (t.perAccount == 0) revert BadConfig();
        terms = t;
        emit TermsChanged(t);
    }

    /// The site turns `link_` into a real link, so only https is allowed.
    function _setAbout(string calldata description_, string calldata link_) private {
        Text.check(bytes(description_), 0, 1000);
        Text.check(bytes(link_), 0, 200);
        if (bytes(link_).length != 0 && (bytes(link_).length < 12 || bytes8(bytes(link_)) != "https://")) revert BadConfig();
        description = description_;
        link = link_;
    }
}
