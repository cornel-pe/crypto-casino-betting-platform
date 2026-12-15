#!/usr/bin/env node
/**
 * Optional Seed Anchor helper for provably fair shared games (Crash, Roulette,
 * Slide, Jackpot, raffles). Zero dependencies required for --commit and --verify;
 * optional `ethers` v6 for --anchor on Base (8453) or Arbitrum One (42161).
 *
 * Protocol (MIT):
 *   1. commitment = 0x + sha256(utf8(serverSeed))
 *   2. Anchor commitment as the order nonce before the future drand round exists.
 *   3. gameSeed   = HMAC-SHA256(key = utf8(serverSeed), message = lowercase 0x resultHash)
 *
 * Usage:
 *   node <file> --commit <serverSeed>
 *   node <file> --verify <serverSeed> <0xResultHash> [0xExpectedCommitment]
 *   ANCHOR_KEY=0x... node <file> --anchor <serverSeed> [base|arbitrum]
 *
 * Independent verifier & spec: https://trinityoracle.dev/seed-anchor
 */
import crypto from "node:crypto";

export const ORACLE_ADDRESS = "0xf6D7335C95239DD697518e575cb0caFD5560099c";
export const SOURCE_TERMS_HASH =
  "0x3d823e84110f9acee2dc0c0108d24732c8817cff92d838b32ac7e61bcd02f083";
const RPCS = {
  base: "https://base-rpc.publicnode.com",
  arbitrum: "https://arbitrum-one-rpc.publicnode.com",
};
const HEX32 = /^0x[0-9a-fA-F]{64}$/;

export function commitServerSeed(serverSeed) {
  if (typeof serverSeed !== "string" || !serverSeed.length) {
    throw new TypeError("serverSeed must be a non-empty string");
  }
  return "0x" + crypto.createHash("sha256").update(serverSeed, "utf8").digest("hex");
}

export function deriveAnchoredSeed(serverSeed, resultHash) {
  if (typeof serverSeed !== "string" || !serverSeed.length) {
    throw new TypeError("serverSeed must be a non-empty string");
  }
  if (typeof resultHash !== "string" || !HEX32.test(resultHash)) {
    throw new TypeError("resultHash must be a 0x-prefixed 32-byte hex string");
  }
  return crypto
    .createHmac("sha256", Buffer.from(serverSeed, "utf8"))
    .update(resultHash.toLowerCase(), "utf8")
    .digest("hex");
}

export function verifyAnchoredSeed({ serverSeed, resultHash, expectedCommitment }) {
  const commitment = commitServerSeed(serverSeed);
  const gameSeed = deriveAnchoredSeed(serverSeed, resultHash);
  const commitmentMatch =
    expectedCommitment === undefined
      ? null
      : commitment === expectedCommitment.toLowerCase();
  return {
    verified: commitmentMatch ?? true,
    commitment,
    gameSeed,
    commitmentMatch,
  };
}

async function main(argv) {
  const [cmd, a, b, c] = argv;
  if (cmd === "--commit" && a) {
    console.log(JSON.stringify({ commitment: commitServerSeed(a) }, null, 2));
    return;
  }
  if (cmd === "--verify" && a && b) {
    const out = verifyAnchoredSeed({ serverSeed: a, resultHash: b, expectedCommitment: c });
    console.log(JSON.stringify(out, null, 2));
    process.exit(out.verified ? 0 : 1);
  }
  if (cmd === "--anchor" && a) {
    const chain = b === "arbitrum" ? "arbitrum" : "base";
    const key = process.env.ANCHOR_KEY;
    if (!key) throw new Error("Set ANCHOR_KEY=0x... to place a $2.50 on-chain anchor");
    const { ethers } = await import("ethers");
    const provider = new ethers.JsonRpcProvider(RPCS[chain]);
    const wallet = new ethers.Wallet(key, provider);
    const oracle = new ethers.Contract(
      ORACLE_ADDRESS,
      [
        "function quoteEthFee() view returns (uint256)",
        "function request(bytes32 nonce, bytes32 requestHash, uint64 deadline) payable returns (bytes32)",
      ],
      wallet
    );
    const commitment = commitServerSeed(a);
    const fee = await oracle.quoteEthFee();
    const tx = await oracle.request(
      commitment,
      SOURCE_TERMS_HASH,
      Math.floor(Date.now() / 1000) + 1020,
      { value: (fee * 102n) / 100n }
    );
    console.log(JSON.stringify({ chain, commitment, paymentTx: tx.hash, verify: `https://trinityoracle.dev/seed-anchor#check=${chain}:${tx.hash}` }, null, 2));
    return;
  }
  console.log("Usage: --commit <seed> | --verify <seed> <0xResultHash> [0xCommitment] | --anchor <seed> [base|arbitrum]");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
