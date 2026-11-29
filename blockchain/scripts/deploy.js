const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with account:", deployer.address);

  const MuseumCatalogNFT = await hre.ethers.getContractFactory("MuseumCatalogNFT");
  const contract = await MuseumCatalogNFT.deploy(deployer.address, deployer.address);
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  const deployTx = contract.deploymentTransaction();
  const receipt = await deployTx.wait();
  const network = await hre.ethers.provider.getNetwork();

  console.log("Chain ID:", network.chainId.toString());
  console.log("Contract Address:", contractAddress);
  console.log("Deploy Tx Hash:", receipt.hash);
  console.log("Deploy gasUsed:", receipt.gasUsed.toString());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});