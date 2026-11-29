// Mencetak 1 edisi contoh ke kontrak yang sudah di-deploy dan mencatat receipt + gasUsed.
// Pakai: npx hardhat run scripts/mint-sample.js --network sepolia
const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const file = path.join(__dirname, "..", "deployments", `${hre.network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Belum ada ${file}. Jalankan deploy.js dulu.`);
  const dep = JSON.parse(fs.readFileSync(file, "utf8"));

  const [curator] = await hre.ethers.getSigners();

  // Pengaman: transaksi ke alamat tanpa kontrak tetap berstatus "sukses" di EVM.
  const code = await hre.ethers.provider.getCode(dep.address);
  if (code === "0x") {
    throw new Error(`Tidak ada kontrak di ${dep.address} pada jaringan '${hre.network.name}'. Deploy ulang dulu.`);
  }
  const contract = await hre.ethers.getContractAt("MuseumCatalogNFT", dep.address, curator);

  const editionId = BigInt(Date.now()); // unik
  const uri = "ipfs://QmContohMetadataCID";
  const catalogHash = "0x" + "ab".repeat(32);

  const tx = await contract.mintEdition(curator.address, editionId, 0, uri, catalogHash);
  const receipt = await tx.wait();
  const minted = receipt.logs.some((l) => { try { return contract.interface.parseLog(l)?.name === "EditionMinted"; } catch { return false; } });
  if (!minted) throw new Error("Event EditionMinted tidak ditemukan; NFT tidak tercetak.");
  console.log("Mint Tx Hash :", receipt.hash);
  console.log("Block        :", receipt.blockNumber);
  console.log("Mint gasUsed :", receipt.gasUsed.toString());
  if (dep.chainId === "11155111") console.log("Etherscan    :", `https://sepolia.etherscan.io/tx/${receipt.hash}`);

  dep.sampleMint = {
    txHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    editionId: editionId.toString(),
  };
  fs.writeFileSync(file, JSON.stringify(dep, null, 2));
  console.log("Receipt mint ditambahkan ke:", file);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
