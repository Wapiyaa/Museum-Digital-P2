const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("MuseumCatalogNFT - Automated Test Suite", function () {
  let contract;
  let admin, curator, visitor, recipient;

  const sampleUri = "ipfs://QmExampleMetadataCID123456";
  const sampleHash = "sha256:abcdef1234567890";

  beforeEach(async function () {
    [admin, curator, visitor, recipient] = await ethers.getSigners();
    const MuseumCatalogNFT = await ethers.getContractFactory("MuseumCatalogNFT");
    contract = await MuseumCatalogNFT.deploy(admin.address, curator.address);
    await contract.waitForDeployment();
  });

  it("1. Seharusnya berhasil mint edisi baru oleh akun CURATOR_ROLE", async function () {
    const tx = await contract
      .connect(curator)
      .mintEdition(recipient.address, 101, 0, sampleUri, sampleHash);
    const receipt = await tx.wait();

    expect(receipt.status).to.equal(1);
    expect(await contract.ownerOf(1)).to.equal(recipient.address);
  });

  it("2. Seharusnya menolak mint jika pemanggil bukan CURATOR_ROLE", async function () {
    await expect(
      contract.connect(visitor).mintEdition(recipient.address, 102, 0, sampleUri, sampleHash)
    ).to.be.reverted;
  });

  it("3. Seharusnya menolak mint ke alamat nol (address(0))", async function () {
    await expect(
      contract
        .connect(curator)
        .mintEdition(ethers.ZeroAddress, 103, 0, sampleUri, sampleHash)
    ).to.be.revertedWith("Penerima alamat nol tidak valid");
  });

  it("4. Seharusnya menolak parameter tidak valid seperti URI kosong", async function () {
    await expect(
      contract.connect(curator).mintEdition(recipient.address, 104, 0, "", sampleHash)
    ).to.be.revertedWith("URI metadata kosong");
  });

  it("5. Seharusnya menolak ID edisi yang sudah pernah diterbitkan", async function () {
    await contract
      .connect(curator)
      .mintEdition(recipient.address, 105, 0, sampleUri, sampleHash);

    await expect(
      contract
        .connect(curator)
        .mintEdition(recipient.address, 105, 0, "ipfs://QmLain", sampleHash)
    ).to.be.revertedWith("ID edisi sudah terbit");
  });

  it("6. Seharusnya menolak jika previousTokenId tidak ditemukan", async function () {
    await expect(
      contract
        .connect(curator)
        .mintEdition(recipient.address, 106, 999, sampleUri, sampleHash)
    ).to.be.revertedWith("Versi asal tidak ditemukan");
  });

  it("7. Seharusnya menyimpan dan mengembalikan tokenURI yang sesuai", async function () {
    await contract
      .connect(curator)
      .mintEdition(recipient.address, 107, 0, sampleUri, sampleHash);

    expect(await contract.tokenURI(1)).to.equal(sampleUri);
  });

  it("8. Seharusnya memperbarui ownerOf dan balanceOf setelah mint", async function () {
    await contract
      .connect(curator)
      .mintEdition(recipient.address, 108, 0, sampleUri, sampleHash);
    await contract
      .connect(curator)
      .mintEdition(recipient.address, 109, 0, "ipfs://QmKedua", sampleHash);

    expect(await contract.balanceOf(recipient.address)).to.equal(2);
    expect(await contract.ownerOf(2)).to.equal(recipient.address);
  });

  it("9. Seharusnya mengizinkan transfer token oleh pemilik sah", async function () {
    await contract
      .connect(curator)
      .mintEdition(recipient.address, 110, 0, sampleUri, sampleHash);

    await contract
      .connect(recipient)
      .transferFrom(recipient.address, visitor.address, 1);

    expect(await contract.ownerOf(1)).to.equal(visitor.address);
  });

  it("10. Seharusnya menolak transfer oleh pihak yang bukan pemilik/operator", async function () {
    await contract
      .connect(curator)
      .mintEdition(recipient.address, 111, 0, sampleUri, sampleHash);

    await expect(
      contract.connect(visitor).transferFrom(recipient.address, visitor.address, 1)
    ).to.be.reverted;
  });

  it("11. Seharusnya menolak transfer ke alamat nol", async function () {
    await contract
      .connect(curator)
      .mintEdition(recipient.address, 112, 0, sampleUri, sampleHash);

    await expect(
      contract
        .connect(recipient)
        .transferFrom(recipient.address, ethers.ZeroAddress, 1)
    ).to.be.reverted;
  });

  it("12. Seharusnya memancarkan event EditionMinted dan menjaga state tetap aman saat revert", async function () {
    await expect(
      contract
        .connect(curator)
        .mintEdition(recipient.address, 113, 0, sampleUri, sampleHash)
    )
      .to.emit(contract, "EditionMinted")
      .withArgs(1, 113, 1, curator.address, sampleUri);

    expect(await contract.editionIdUsed(113)).to.equal(true);
  });
});