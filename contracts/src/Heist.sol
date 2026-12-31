// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {Nest} from "./pq/Nest.sol";

/**
 * @title Heist
 * @notice An open invitation to steal a penguin.
 *
 * One Nest holds a penguin and a prize. The private key of the ordinary wallet that opened it
 * and pays its gas is published. In a normal NFT collection that key would be the whole
 * story. Here anyone can bring it, or anything else, and try: every attempt is a real call
 * to the real Nest, and the contract writes down what happened.
 *
 * Nothing stops a thief from calling the Nest directly instead; this is the public scoreboard.
 */
contract Heist {
    enum Method {
        LeakedWalletKey,
        OwnQuantumKey,
        AlteredSignature,
        Other
    }

    struct Attempt {
        address thief;
        Method method;
        uint40 time;
        bytes4 reason;
    }

    Nest public immutable nest;
    IERC721 public immutable collection;
    uint256 public immutable tokenId;

    Attempt[] private _attempts;
    mapping(Method => uint256) public attemptsBy;
    mapping(address => uint256) public attemptsOf;
    address public winner;

    event Tried(address indexed thief, Method indexed method, bool stolen, bytes4 reason);

    error AlreadyStolen();

    constructor(Nest nest_, IERC721 collection_, uint256 tokenId_) {
        nest = nest_;
        collection = collection_;
        tokenId = tokenId_;
    }

    /// @notice Tries to run `calls` as the Nest with whatever key material you have. If it
    ///         works, the calls really happen: the penguin and the prize are yours.
    function attempt(Method method, Nest.Call[] calldata calls, uint256 deadline, bytes calldata pk, bytes calldata sig)
        external
        returns (bool stolen)
    {
        if (winner != address(0)) revert AlreadyStolen();
        bytes4 reason;
        try nest.execute(calls, deadline, pk, sig) {
            stolen = collection.ownerOf(tokenId) != address(nest);
            if (stolen) winner = msg.sender;
        } catch (bytes memory err) {
            reason = bytes4(err);
        }
        _attempts.push(Attempt(msg.sender, method, uint40(block.timestamp), reason));
        ++attemptsBy[method];
        ++attemptsOf[msg.sender];
        emit Tried(msg.sender, method, stolen, reason);
    }

    function attemptCount() external view returns (uint256) {
        return _attempts.length;
    }

    /// @notice Attempts, newest first.
    function attempts(uint256 offset, uint256 limit) external view returns (Attempt[] memory out) {
        uint256 total = _attempts.length;
        if (offset >= total) return out;
        uint256 n = total - offset < limit ? total - offset : limit;
        out = new Attempt[](n);
        for (uint256 i = 0; i < n; ++i) {
            out[i] = _attempts[total - 1 - offset - i];
        }
    }
}
