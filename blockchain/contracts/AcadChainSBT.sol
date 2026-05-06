// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract AcadChainSBT is ERC721URIStorage, Ownable {
    uint256 private _nextTokenId;

    struct Certificate {
        string documentHash;
        bool isRevoked;
        bool exists;
    }

    mapping(string => Certificate) public certificates;
    bytes32 public currentMerkleRoot;

    // FIX 1: OpenZeppelin v4 Ownable automatically uses msg.sender, no argument needed here
    constructor() ERC721("AcadChain Credential", "ACAD") {}

    // FIX 2: OpenZeppelin v4 uses _beforeTokenTransfer instead of _update
    function _beforeTokenTransfer(
        address from,
        address to,
        uint256 tokenId,
        uint256 batchSize
    ) internal virtual override {
        require(from == address(0) || to == address(0), "Soulbound: Transfer not allowed");
        super._beforeTokenTransfer(from, to, tokenId, batchSize);
    }

    // 2. Issue Single Certificate
    function issueCertificate(address student, string memory cid, string memory documentHash) public onlyOwner {
        require(!certificates[documentHash].exists, "Certificate already exists");

        uint256 tokenId = _nextTokenId;
        _nextTokenId++;
        _mint(student, tokenId);
        _setTokenURI(tokenId, cid);

        certificates[documentHash] = Certificate({
            documentHash: documentHash,
            isRevoked: false,
            exists: true
        });
    }

    // 3. Revoke Certificate
    function revokeCertificate(string memory documentHash) public onlyOwner {
        require(certificates[documentHash].exists, "Certificate does not exist");
        certificates[documentHash].isRevoked = true;
    }

    // 4. Verify Single Document
    function verifyDocument(string memory documentHash) public view returns (bool exists, bool isRevoked) {
        Certificate memory cert = certificates[documentHash];
        return (cert.exists, cert.isRevoked);
    }

    // 5. Publish Merkle Root (Enterprise Bulk Compression)
    function publishBatchRoot(bytes32 merkleRoot) public onlyOwner {
        currentMerkleRoot = merkleRoot;
    }

    // 6. Verify Merkle Proof
    function verifyWithMerkle(bytes32 leaf, bytes32[] memory proof) public view returns (bool) {
        bytes32 computedHash = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            bytes32 proofElement = proof[i];
            if (computedHash <= proofElement) {
                computedHash = keccak256(abi.encodePacked(computedHash, proofElement));
            } else {
                computedHash = keccak256(abi.encodePacked(proofElement, computedHash));
            }
        }
        return computedHash == currentMerkleRoot;
    }
}