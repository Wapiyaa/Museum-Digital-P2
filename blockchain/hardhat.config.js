require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config({ path: "../../.env" });

const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL || "";
const PRIVATE_KEY_DEPLOYER = (process.env.PRIVATE_KEY_DEPLOYER || "").trim();

function formatPrivateKey(rawKey) {
  const isHex64 = /^0x[0-9a-fA-F]{64}$/.test(rawKey) || /^[0-9a-fA-F]{64}$/.test(rawKey);
  if (!isHex64) {
    return null;
  }
  return rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;
}

const normalizedKey = formatPrivateKey(PRIVATE_KEY_DEPLOYER);

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      evmVersion: "cancun",
    },
  },
  networks: {
    localhost: {
      url: "http://127.0.0.1:8545",
    },
    sepolia: {
      url: SEPOLIA_RPC_URL,
      accounts: normalizedKey ? [normalizedKey] : [],
      chainId: 11155111,
    },
  },
};