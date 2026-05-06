const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  console.log("Deploying Enterprise Contract...");
  const AcadChainSBT = await hre.ethers.getContractFactory("AcadChainSBT");
  const acadChain = await AcadChainSBT.deploy();

  await acadChain.waitForDeployment();
  const contractAddress = await acadChain.getAddress();
  
  console.log(`✅ Contract deployed to: ${contractAddress}`);

  // 1. AUTOMATICALLY INJECT ADDRESS INTO BACKEND .ENV
  const envPath = path.join(__dirname, "../../backend/.env");
  if (fs.existsSync(envPath)) {
    let envContent = fs.readFileSync(envPath, "utf8");
    // Replace the old address with the new one
    envContent = envContent.replace(/CONTRACT_ADDRESS=.*/g, `CONTRACT_ADDRESS=${contractAddress}`);
    fs.writeFileSync(envPath, envContent);
    console.log("✅ Contract Address auto-injected into backend .env");
  } else {
    console.log("⚠️ Backend .env not found. Please ensure it exists.");
  }

  // 2. AUTOMATICALLY COPY ABI TO BACKEND
  const abiPath = path.join(__dirname, "../artifacts/contracts/AcadChainSBT.sol/AcadChainSBT.json");
  const destAbiPath = path.join(__dirname, "../../backend/contractABI.json");
  
  if (fs.existsSync(abiPath)) {
    fs.copyFileSync(abiPath, destAbiPath);
    console.log("✅ ABI auto-copied to backend");
  } else {
    console.log("⚠️ ABI file not found. Did the contract compile?");
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});