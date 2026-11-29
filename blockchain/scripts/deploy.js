const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  if (!deployer) {
    throw new Error("Tidak ada akun deployer. Untuk Sepolia, isi PRIVATE_KEY_DEPLOYER di .env.");
  }
  const network = await hre.ethers.provider.getNetwork();
  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log("Jaringan        :", hre.network.name, `(chainId ${network.chainId})`);
  console.log("Deployer        :", deployer.address);
  console.log("Saldo deployer  :", hre.ethers.formatEther(balance), "ETH");

  const Factory = await hre.ethers.getContractFactory("MuseumCatalogNFT");
  const contract = await Factory.deploy(deployer.address, deployer.address);
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  const receipt = await contract.deploymentTransaction().wait();

  console.log("Contract Address:", address);
  console.log("Deploy Tx Hash  :", receipt.hash);
  console.log("Block           :", receipt.blockNumber);
  console.log("Deploy gasUsed  :", receipt.gasUsed.toString());

  let etherscan = null;
  if (network.chainId === 11155111n) {
    etherscan = {
      contract: `https://sepolia.etherscan.io/address/${address}`,
      tx: `https://sepolia.etherscan.io/tx/${receipt.hash}`,
    };
    console.log("Etherscan (kontrak):", etherscan.contract);
    console.log("Etherscan (tx)      :", etherscan.tx);
  }

  // Simpan bukti deploy + ABI untuk laporan dan frontend
  const artifact = await hre.artifacts.readArtifact("MuseumCatalogNFT");
  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const record = {
    network: hre.network.name,
    chainId: network.chainId.toString(),
    contract: "MuseumCatalogNFT",
    address,
    deployer: deployer.address,
    deployTxHash: receipt.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    deployedAt: new Date().toISOString(),
    etherscan,
    abi: artifact.abi,
  };
  const file = path.join(outDir, `${hre.network.name}.json`);
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
  console.log("Bukti deploy disimpan ke:", file);
  console.log("\nCatatan: isi VITE_CONTRACT_ADDRESS_" + (network.chainId === 11155111n ? "SEPOLIA" : "LOCAL") + "=" + address + " di .env frontend.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
