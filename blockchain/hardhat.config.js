require("@nomicfoundation/hardhat-toolbox");
const path = require("path");
const dotenv = require("dotenv");

// Baca .env dari root repo (../.env). Fallback ke blockchain/.env bila ada.
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config({ path: path.resolve(__dirname, ".env") });

const SEPOLIA_RPC_URL = (process.env.SEPOLIA_RPC_URL || "").trim();
const PRIVATE_KEY_DEPLOYER = (process.env.PRIVATE_KEY_DEPLOYER || "").trim();
const ETHERSCAN_API_KEY = (process.env.ETHERSCAN_API_KEY || "").trim();

function formatPrivateKey(rawKey) {
  const isHex64 = /^0x[0-9a-fA-F]{64}$/.test(rawKey) || /^[0-9a-fA-F]{64}$/.test(rawKey);
  if (!isHex64) return null;
  return rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;
}

const normalizedKey = formatPrivateKey(PRIVATE_KEY_DEPLOYER);

const networks = {
  localhost: { url: "http://127.0.0.1:8545" },
};

// Jaringan sepolia hanya didaftarkan bila RPC URL terisi (menghindari error saat test/coverage).
if (SEPOLIA_RPC_URL) {
  networks.sepolia = {
    url: SEPOLIA_RPC_URL,
    accounts: normalizedKey ? [normalizedKey] : [],
    chainId: 11155111,
  };
}

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: { evmVersion: "cancun" },
  },
  networks,
  etherscan: { apiKey: ETHERSCAN_API_KEY },
  gasReporter: { enabled: process.env.REPORT_GAS === "true" },
};