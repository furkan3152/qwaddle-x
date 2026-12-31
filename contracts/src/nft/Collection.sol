// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC2981} from "@openzeppelin/contracts/interfaces/IERC2981.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Qwaddle} from "../Qwaddle.sol";
import {PixelLayers, SSTORE2} from "./PixelLayers.sol";
import {PixelRenderer} from "./PixelRenderer.sol";

/**
 * @title Collection
 * @notice A 32x32 pixel collection whose art lives in contract code, minted only into
 *         quantum-safe accounts.
 *
 * Every token carries its quantum history. It starts Unbroken; if it is ever moved to an
 * account an ordinary key can control, it becomes Broken for good. An ordinary ERC-721
 * otherwise: owners may send it anywhere, and that choice is what the mark records.
 */
contract Collection is ERC721, IERC2981 {
    using Strings for uint256;

    struct Config {
        string name;
        string symbol;
        string description;
        uint32 maxSupply;
        uint32 reserve; // free tokens for the creator, at most 10% of maxSupply
        uint32 perAccount;
        uint16 royaltyBps;
        uint96 price;
        address payout; // receives mint income and royalties
        Schedule schedule;
    }

    /// Unix times; 0 means that door stays shut.
    struct Schedule {
        bytes32 passRoot; // Merkle root of the addresses that hold a mint pass
        uint40 passStart;
        uint40 badgeStart; // holders of X Layer's PQSBT, and wallets that switched off their old key
        uint40 publicStart;
    }

    /**
     * A mint pass belongs to an ordinary address: a token holder in a snapshot, the one-time
     * key inside an invite code, or a wallet holding X Layer's PQSBT (no proof needed). That
     * address signs which account may use it, so a pass seen in the mempool is useless to
     * anyone else, and the signature can do nothing but let that account mint.
     */
    struct Pass {
        address holder;
        bytes32[] proof;
        bytes signature;
    }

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

    uint256 public constant MAX_SUPPLY = 10_000;
    uint256 internal constant MAX_CATEGORIES = 16;
    uint256 internal constant MAX_TRAITS = 64;
    /// EIP-2935: X Layer keeps the last 8191 block hashes (over two hours) in this contract.
    address internal constant HASH_HISTORY = 0x0000F90827F1C53a10cb7A02335B175320002935;
    uint256 internal constant HASH_WINDOW = 8191;

    PixelRenderer public immutable renderer;

    Qwaddle public qwaddle;
    address public creator;
    address public payout;
    uint32 public maxSupply;
    uint32 public reserve;
    uint32 public perAccount;
    uint16 public royaltyBps;
    bool public isSealed;
    uint96 public price;
    uint32 public totalMinted;
    uint32 public reserveMinted;
    /// Tokens 1..revealed have their final art.
    uint32 public revealed;
    /// If nobody reveals for two hours, waiting tokens draw from a fresh block (see _settle).
    uint32 private _redrawUpTo;
    uint40 private _redrawBlock;

    Schedule public schedule;
    string private _name;
    string private _symbol;
    string public description;
    bytes public palette;
    Category[] private _categories;
    address[] private _lists; // pieces of the published pass list

    mapping(address => uint256) public mintedBy;
    mapping(address => bool) public passUsed;
    mapping(uint256 => uint256) private _drawBlock;
    mapping(uint256 => bytes32) private _seed;
    mapping(uint256 => bool) private _broken;
    /// How many times a token has changed hands. The market uses it to retire old listings.
    mapping(uint256 => uint256) public moves;

    event Broken(uint256 indexed tokenId, address indexed to);
    event Revealed(uint256 indexed tokenId, bytes32 seed);
    event Sealed();
    event ScheduleChanged(Schedule schedule);

    error AlreadyInitialized();
    error BadConfig();
    error BadText();
    error BadTraits();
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

    constructor(PixelRenderer renderer_) ERC721("", "") {
        renderer = renderer_;
        creator = address(1); // the implementation itself can never be initialized
    }

    function initialize(Qwaddle qwaddle_, address creator_, Config calldata c) external {
        if (creator != address(0)) revert AlreadyInitialized();
        _checkText(bytes(c.name), 1, 48);
        _checkText(bytes(c.symbol), 1, 12);
        _checkText(bytes(c.description), 0, 500);
        if (c.maxSupply == 0 || c.maxSupply > MAX_SUPPLY || uint256(c.reserve) * 10 > c.maxSupply) revert BadConfig();
        if (c.perAccount == 0 || c.royaltyBps > qwaddle_.MAX_ROYALTY_BPS() || c.payout == address(0)) revert BadConfig();
        qwaddle = qwaddle_;
        creator = creator_;
        payout = c.payout;
        maxSupply = c.maxSupply;
        reserve = c.reserve;
        perAccount = c.perAccount;
        royaltyBps = c.royaltyBps;
        price = c.price;
        schedule = c.schedule;
        _name = c.name;
        _symbol = c.symbol;
        description = c.description;
    }

    // -------------------------------------------------------------- creator

    function setPalette(bytes calldata rgb) external setup {
        if (palette.length != 0 || rgb.length == 0 || rgb.length % 3 != 0 || rgb.length > 3 * PixelLayers.MAX_PALETTE) {
            revert BadTraits();
        }
        palette = rgb;
    }

    function addCategory(string calldata name_) external setup {
        if (_categories.length == MAX_CATEGORIES) revert BadTraits();
        _checkText(bytes(name_), 1, 32);
        // "Quantum history" is written by this contract alone. Nobody may add a look-alike trait.
        if (_startsWithQuantum(bytes(name_))) revert BadText();
        _categories.push().name = name_;
    }

    function addTraits(uint256 c, string[] calldata names, uint16[] calldata weights, bytes[] calldata layers)
        external
        setup
    {
        if (palette.length == 0 || names.length != weights.length || names.length != layers.length) revert BadTraits();
        Category storage cat = _categories[c];
        if (cat.traits.length + names.length > MAX_TRAITS) revert BadTraits();
        uint256 colours = palette.length / 3;
        for (uint256 i = 0; i < names.length; ++i) {
            _checkText(bytes(names[i]), 1, 32);
            if (weights[i] == 0) revert BadTraits();
            PixelLayers.validate(layers[i], colours);
            cat.traits.push(Trait(names[i], weights[i], SSTORE2.write(layers[i])));
            cat.totalWeight += weights[i];
        }
    }

    /// @notice Freezes the art forever. Nothing can be minted before this.
    function seal() external setup {
        if (_categories.length == 0) revert BadTraits();
        for (uint256 i = 0; i < _categories.length; ++i) {
            if (_categories[i].traits.length == 0) revert BadTraits();
        }
        isSealed = true;
        emit Sealed();
    }

    /// @notice The creator can open and close doors and add passes. Supply, price, reserve and
    ///         art cannot change.
    function setSchedule(Schedule calldata s) external onlyCreator {
        schedule = s;
        emit ScheduleChanged(s);
    }

    /// @notice Publishes the addresses behind `passRoot`, 20 bytes each and in the tree's input order,
    ///         so every holder can find their proof without anyone's server. Several calls add up.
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
        _enter(pass);
        if (quantity == 0 || mintedBy[msg.sender] + quantity > perAccount) revert AccountLimit();
        if (totalMinted + quantity > maxSupply - (reserve - reserveMinted)) revert SoldOut();
        if (msg.value != uint256(price) * quantity) revert WrongPayment();
        mintedBy[msg.sender] += quantity;
        _mintTo(msg.sender, quantity, price);
        if (msg.value != 0) {
            uint256 fee = (msg.value * qwaddle.MINT_FEE_BPS()) / 10_000;
            (bool a,) = qwaddle.treasury().call{value: fee}("");
            (bool b,) = payout.call{value: msg.value - fee}("");
            if (!a || !b) revert PayoutFailed();
        }
    }

    function _enter(Pass calldata pass) private {
        Schedule memory s = schedule;
        if (_open(s.publicStart)) return;
        if (pass.holder == address(0)) {
            if (_open(s.badgeStart) && qwaddle.hasUpgradedWallet(msg.sender)) return;
            revert NotOpen();
        }
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(pass.holder))));
        bool listed = _open(s.passStart) && MerkleProof.verifyCalldata(pass.proof, s.passRoot, leaf);
        if (!listed && !(_open(s.badgeStart) && qwaddle.hasBadge(pass.holder))) revert BadPass();
        if (passUsed[pass.holder] || ECDSA.recover(passDigest(msg.sender), pass.signature) != pass.holder) revert BadPass();
        passUsed[pass.holder] = true;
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
        if (!qwaddle.isQuantumSafe(to)) revert NotQuantumSafe();
        _settle(4);
        uint256 id = totalMinted;
        for (uint256 i = 0; i < quantity; ++i) {
            _drawBlock[++id] = block.number + 1;
            _mint(to, id);
            qwaddle.record(Qwaddle.Kind.Mint, address(this), id, true, address(0), to, unitPrice);
        }
        totalMinted = uint32(id);
    }

    // --------------------------------------------------------------- reveal

    /// @notice Fixes the art of up to `max` waiting tokens. Anyone may call it; mints also do.
    function reveal(uint256 max) external {
        _settle(max);
    }

    /// Art comes from the hash of the block after the mint, so nobody, including the minter's
    /// own batch, can know it in time to back out. If a token waits past the hash window, all
    /// waiting tokens draw again from the next block.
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
            emit Revealed(id, seed);
        }
        revealed = uint32(id);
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

    /// @notice True while every account that ever held the token was quantum-safe at the time.
    function isUnbroken(uint256 tokenId) public view returns (bool) {
        return !_broken[tokenId] && qwaddle.isQuantumSafe(_requireOwned(tokenId));
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = super._update(to, tokenId, auth);
        if (from == address(0)) return from;
        ++moves[tokenId];
        // A Nest counts only once it is deployed: before that nobody can tell what the address is.
        // The sender is asked too: an upgraded wallet may have switched its old key back on.
        if (!_broken[tokenId] && !(qwaddle.isQuantumSafe(to) && qwaddle.isQuantumSafe(from))) {
            _breakHistory(tokenId, to);
        }
        // The market writes its own entry for a sale.
        if (msg.sender != address(qwaddle.market())) {
            qwaddle.record(Qwaddle.Kind.Transfer, address(this), tokenId, !_broken[tokenId], from, to, 0);
        }
    }

    /// @notice Anyone may report a token whose holder is not quantum-safe right now, for example an
    ///         upgraded wallet that switched its old key back on.
    function report(uint256 tokenId) external {
        address holder = _requireOwned(tokenId);
        if (!_broken[tokenId] && !qwaddle.isQuantumSafe(holder)) _breakHistory(tokenId, holder);
    }

    function _breakHistory(uint256 tokenId, address holder) private {
        _broken[tokenId] = true;
        emit Broken(tokenId, holder);
    }

    // ---------------------------------------------------------------- views

    function name() public view override returns (string memory) {
        return _name;
    }

    function symbol() public view override returns (string memory) {
        return _symbol;
    }

    function categoryCount() external view returns (uint256) {
        return _categories.length;
    }

    function category(uint256 c) external view returns (Category memory) {
        return _categories[c];
    }

    function layer(uint256 c, uint256 t) external view returns (bytes memory) {
        return SSTORE2.read(_categories[c].traits[t].layer);
    }

    struct Token {
        address owner;
        uint32 moves;
        bool unbroken;
        bytes32 seed; // 0 while the art waits for its block
    }

    /// @notice Everything about tokens `from`..`to` in one call; the site draws them from this.
    function tokens(uint256 from, uint256 to) external view returns (Token[] memory out) {
        if (to > totalMinted) to = totalMinted;
        if (from == 0 || from > to) return out;
        out = new Token[](to + 1 - from);
        for (uint256 i = from; i <= to; ++i) {
            out[i - from] = Token(_ownerOf(i), uint32(moves[i]), isUnbroken(i), _seed[i]);
        }
    }

    /// @notice Trait index per category. Reverts while the token waits for its block.
    function traitsOf(uint256 tokenId) public view returns (uint256[] memory idx) {
        _requireOwned(tokenId);
        bytes32 seed = _seed[tokenId];
        if (seed == 0) revert NotRevealed();
        idx = new uint256[](_categories.length);
        for (uint256 c = 0; c < idx.length; ++c) {
            Category storage cat = _categories[c];
            uint256 r = uint256(keccak256(abi.encode(seed, c))) % cat.totalWeight;
            uint256 t;
            while (r >= cat.traits[t].weight) {
                r -= cat.traits[t].weight;
                ++t;
            }
            idx[c] = t;
        }
    }

    function imageOf(uint256 tokenId) external view returns (string memory) {
        (,, bytes[] memory layers) = _resolve(traitsOf(tokenId), 0);
        return renderer.svg(layers, palette);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        (string[] memory cats, string[] memory names, bytes[] memory layers) = _resolve(traitsOf(tokenId), 1);
        cats[cats.length - 1] = "Quantum history";
        names[names.length - 1] = isUnbroken(tokenId) ? "Unbroken" : "Broken";
        return renderer.tokenURI(string.concat(_name, " #", tokenId.toString()), description, cats, names, layers, palette);
    }

    /// @notice Collection metadata; the image stacks the first trait of every category.
    function contractURI() external view returns (string memory) {
        (,, bytes[] memory layers) = _resolve(new uint256[](_categories.length), 0);
        return renderer.contractURI(_name, description, layers, palette);
    }

    function royaltyInfo(uint256, uint256 salePrice) external view returns (address, uint256) {
        return (payout, (salePrice * royaltyBps) / 10_000);
    }

    function supportsInterface(bytes4 id) public view override(ERC721, IERC165) returns (bool) {
        return id == type(IERC2981).interfaceId || super.supportsInterface(id);
    }

    function _resolve(uint256[] memory idx, uint256 extra)
        private
        view
        returns (string[] memory cats, string[] memory names, bytes[] memory layers)
    {
        cats = new string[](idx.length + extra);
        names = new string[](idx.length + extra);
        layers = new bytes[](idx.length);
        for (uint256 c = 0; c < idx.length; ++c) {
            Trait storage t = _categories[c].traits[idx[c]];
            cats[c] = _categories[c].name;
            names[c] = t.name;
            layers[c] = SSTORE2.read(t.layer);
        }
    }

    function _startsWithQuantum(bytes memory s) private pure returns (bool) {
        bytes memory q = "quantum";
        uint256 i;
        while (i < s.length && s[i] == " ") ++i;
        if (s.length - i < q.length) return false;
        for (uint256 k = 0; k < q.length; ++k) {
            if (s[i + k] | 0x20 != q[k]) return false;
        }
        return true;
    }

    /// Printable ASCII without '"' and '\', so text can go into JSON as it is.
    function _checkText(bytes memory s, uint256 min, uint256 max) private pure {
        if (s.length < min || s.length > max) revert BadText();
        for (uint256 i = 0; i < s.length; ++i) {
            bytes1 ch = s[i];
            if (ch < 0x20 || ch > 0x7e || ch == '"' || ch == "\\") revert BadText();
        }
    }
}
