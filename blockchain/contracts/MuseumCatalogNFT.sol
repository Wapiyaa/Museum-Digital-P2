// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";

contract MuseumCatalogNFT is ERC721URIStorage, AccessControl {
    bytes32 public constant CURATOR_ROLE = keccak256("CURATOR_ROLE");
    uint256 private _nextTokenId = 1;

    struct Edition {
        uint256 editionId;
        uint256 version;
        uint256 previousTokenId;
        address curator;
        string catalogHash;
        bool exists;
    }

    mapping(uint256 => Edition) public tokenEditions;
    mapping(uint256 => bool) public editionIdUsed;

    event EditionMinted(
        uint256 indexed tokenId,
        uint256 indexed editionId,
        uint256 version,
        address indexed curator,
        string tokenURI
    );

    constructor(address initialAdmin, address initialCurator)
        ERC721("Museum Digital Terpadu", "MDT")
    {
        require(initialAdmin != address(0), "Admin tidak valid");
        require(initialCurator != address(0), "Kurator tidak valid");

        _grantRole(DEFAULT_ADMIN_ROLE, initialAdmin);
        _grantRole(CURATOR_ROLE, initialCurator);
    }

    function mintEdition(
        address to,
        uint256 editionId,
        uint256 previousTokenId,
        string memory uri,
        string memory catalogHash
    ) external onlyRole(CURATOR_ROLE) returns (uint256) {
        require(to != address(0), "Penerima alamat nol tidak valid");
        require(editionId > 0, "ID edisi tidak valid");
        require(!editionIdUsed[editionId], "ID edisi sudah terbit");
        require(bytes(uri).length > 0, "URI metadata kosong");
        require(bytes(catalogHash).length > 0, "Hash katalog kosong");

        uint256 version = 1;
        if (previousTokenId != 0) {
            require(_ownerOf(previousTokenId) != address(0), "Versi asal tidak ditemukan");
            version = tokenEditions[previousTokenId].version + 1;
        }

        uint256 tokenId = _nextTokenId++;
        editionIdUsed[editionId] = true;

        _safeMint(to, tokenId);
        _setTokenURI(tokenId, uri);

        tokenEditions[tokenId] = Edition({
            editionId: editionId,
            version: version,
            previousTokenId: previousTokenId,
            curator: msg.sender,
            catalogHash: catalogHash,
            exists: true
        });

        emit EditionMinted(tokenId, editionId, version, msg.sender, uri);
        return tokenId;
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721URIStorage, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}