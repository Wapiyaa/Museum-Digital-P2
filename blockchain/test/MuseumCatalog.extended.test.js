const { expect } = require("chai");
const { ethers } = require("hardhat");

// Pelengkap MuseumCatalog.test.js: menutup semua cabang require/versioning/role
// supaya coverage statement & branch > 80%.
describe("MuseumCatalogNFT - Test Tambahan (versi, role, validasi, ERC-165)", function () {
  let contract, CURATOR_ROLE, DEFAULT_ADMIN_ROLE;
  let admin, curator, visitor, recipient;

  const uri = "ipfs://QmContohMetadataCID";
  const hash = "0x" + "ab".repeat(32);

  beforeEach(async function () {
    [admin, curator, visitor, recipient] = await ethers.getSigners();
    const F = await ethers.getContractFactory("MuseumCatalogNFT");
    contract = await F.deploy(admin.address, curator.address);
    await contract.waitForDeployment();
    CURATOR_ROLE = await contract.CURATOR_ROLE();
    DEFAULT_ADMIN_ROLE = await contract.DEFAULT_ADMIN_ROLE();
  });

  it("13. Constructor menetapkan admin dan kurator dengan benar", async function () {
    expect(await contract.hasRole(DEFAULT_ADMIN_ROLE, admin.address)).to.equal(true);
    expect(await contract.hasRole(CURATOR_ROLE, curator.address)).to.equal(true);
    expect(await contract.hasRole(CURATOR_ROLE, visitor.address)).to.equal(false);
    expect(await contract.name()).to.equal("Museum Digital Terpadu");
    expect(await contract.symbol()).to.equal("MDT");
  });

  it("14. Constructor menolak admin alamat nol", async function () {
    const F = await ethers.getContractFactory("MuseumCatalogNFT");
    await expect(F.deploy(ethers.ZeroAddress, curator.address)).to.be.revertedWith("Admin tidak valid");
  });

  it("15. Constructor menolak kurator alamat nol", async function () {
    const F = await ethers.getContractFactory("MuseumCatalogNFT");
    await expect(F.deploy(admin.address, ethers.ZeroAddress)).to.be.revertedWith("Kurator tidak valid");
  });

  it("16. Menolak ID edisi 0", async function () {
    await expect(
      contract.connect(curator).mintEdition(recipient.address, 0, 0, uri, hash)
    ).to.be.revertedWith("ID edisi tidak valid");
  });

  it("17. Menolak hash katalog kosong", async function () {
    await expect(
      contract.connect(curator).mintEdition(recipient.address, 201, 0, uri, "")
    ).to.be.revertedWith("Hash katalog kosong");
  });

  it("18. Menyimpan struct Edition (editionId, version, kurator, hash, exists) dengan benar", async function () {
    await contract.connect(curator).mintEdition(recipient.address, 202, 0, uri, hash);
    const e = await contract.tokenEditions(1);
    expect(e.editionId).to.equal(202);
    expect(e.version).to.equal(1);
    expect(e.previousTokenId).to.equal(0);
    expect(e.curator).to.equal(curator.address);
    expect(e.catalogHash).to.equal(hash);
    expect(e.exists).to.equal(true);
  });

  it("19. Edisi revisi (previousTokenId valid) menaikkan versi menjadi 2 dan 3", async function () {
    await contract.connect(curator).mintEdition(recipient.address, 301, 0, uri, hash);
    await contract.connect(curator).mintEdition(recipient.address, 302, 1, uri + "-v2", hash);
    await contract.connect(curator).mintEdition(recipient.address, 303, 2, uri + "-v3", hash);

    expect((await contract.tokenEditions(2)).version).to.equal(2);
    expect((await contract.tokenEditions(2)).previousTokenId).to.equal(1);
    expect((await contract.tokenEditions(3)).version).to.equal(3);
    // token lama tetap utuh (riwayat tidak ditimpa)
    expect(await contract.tokenURI(1)).to.equal(uri);
    expect((await contract.tokenEditions(1)).version).to.equal(1);
  });

  it("20. tokenId bertambah berurutan dari 1", async function () {
    await contract.connect(curator).mintEdition(recipient.address, 401, 0, uri, hash);
    await contract.connect(curator).mintEdition(recipient.address, 402, 0, uri, hash);
    expect(await contract.ownerOf(1)).to.equal(recipient.address);
    expect(await contract.ownerOf(2)).to.equal(recipient.address);
    await expect(contract.ownerOf(3)).to.be.reverted;
  });

  it("21. Mint yang gagal tidak menghabiskan ID edisi maupun tokenId", async function () {
    await expect(
      contract.connect(curator).mintEdition(recipient.address, 501, 0, "", hash)
    ).to.be.reverted;
    expect(await contract.editionIdUsed(501)).to.equal(false);

    await contract.connect(curator).mintEdition(recipient.address, 501, 0, uri, hash);
    expect(await contract.ownerOf(1)).to.equal(recipient.address); // tokenId tetap 1
    expect(await contract.editionIdUsed(501)).to.equal(true);
  });

  it("22. Admin dapat memberi CURATOR_ROLE, dan kurator baru boleh mint", async function () {
    await expect(contract.connect(visitor).mintEdition(recipient.address, 601, 0, uri, hash)).to.be.reverted;
    await contract.connect(admin).grantRole(CURATOR_ROLE, visitor.address);
    await contract.connect(visitor).mintEdition(recipient.address, 601, 0, uri, hash);
    expect(await contract.ownerOf(1)).to.equal(recipient.address);
  });

  it("23. Setelah role dicabut, kurator tidak bisa mint lagi", async function () {
    await contract.connect(admin).revokeRole(CURATOR_ROLE, curator.address);
    await expect(contract.connect(curator).mintEdition(recipient.address, 701, 0, uri, hash)).to.be.reverted;
  });

  it("24. Admin tanpa CURATOR_ROLE tidak bisa mint, dan non-admin tidak bisa grantRole", async function () {
    await expect(contract.connect(admin).mintEdition(recipient.address, 801, 0, uri, hash)).to.be.reverted;
    await expect(contract.connect(visitor).grantRole(CURATOR_ROLE, visitor.address)).to.be.reverted;
  });

  it("25. tokenURI token yang belum ada akan revert", async function () {
    await expect(contract.tokenURI(999)).to.be.reverted;
  });

  it("26. supportsInterface: ERC-721, ERC-721 Metadata, AccessControl, ERC-165, dan id acak", async function () {
    expect(await contract.supportsInterface("0x80ac58cd")).to.equal(true); // ERC721
    expect(await contract.supportsInterface("0x5b5e139f")).to.equal(true); // ERC721Metadata
    expect(await contract.supportsInterface("0x7965db0b")).to.equal(true); // AccessControl
    expect(await contract.supportsInterface("0x01ffc9a7")).to.equal(true); // ERC165
    expect(await contract.supportsInterface("0xffffffff")).to.equal(false);
  });

  it("27. Event EditionMinted pada edisi revisi membawa versi 2 dan kurator yang benar", async function () {
    await contract.connect(curator).mintEdition(recipient.address, 901, 0, uri, hash);
    await expect(contract.connect(curator).mintEdition(recipient.address, 902, 1, uri + "-v2", hash))
      .to.emit(contract, "EditionMinted")
      .withArgs(2, 902, 2, curator.address, uri + "-v2");
  });

  it("28. Mencatat gasUsed mint (bukti untuk laporan)", async function () {
    const tx = await contract.connect(curator).mintEdition(recipient.address, 1001, 0, uri, hash);
    const receipt = await tx.wait();
    console.log("      gasUsed mintEdition:", receipt.gasUsed.toString());
    expect(receipt.gasUsed).to.be.greaterThan(0n);
  });
});
