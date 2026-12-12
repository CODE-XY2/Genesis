#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { checkEnvPresence } from "../packages/shared/dist/index.js";

const rootDir = path.resolve(import.meta.dirname, "..");
const examplePath = path.join(rootDir, ".env.example");
const localEnvPath = path.join(rootDir, ".env");

function parseEnvFile(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    values[key] = value;
  }
  return values;
}

if (!fs.existsSync(examplePath)) {
  console.error("FAIL: Missing .env.example at", examplePath);
  process.exit(1);
}

const templateVars = parseEnvFile(examplePath);
const requiredKeys = Object.keys(templateVars);

const REQUIRED_CORE = [
  "NODE_ENV",
  "APP_WEB_PORT",
  "APP_API_PORT",
  "SCI_SERVICE_PORT",
  "NEXT_PUBLIC_API_URL",
  "POSTGRES_HOST",
  "POSTGRES_PORT",
  "POSTGRES_DB",
  "DATABASE_URL",
  "REDIS_URL",
  "GLOBAL_INFERENCE_CONCURRENCY",
  "MAX_UPLOAD_FILE_BYTES",
  "SCI_SERVICE_URL",
  "OLLAMA_BASE_URL",
  "OLLAMA_DOCKER_BASE_URL",
  "TRUEFORGE_BASE_URL",
  "TRUEFORGE_STANDALONE",
  "NETWORK_POLICY_ENABLED",
  "OUTBOUND_URL_ALLOWED_HOSTS",
];

const templatePresence = checkEnvPresence(templateVars, REQUIRED_CORE);
if (!templatePresence.ok) {
  console.error("FAIL: Missing required keys in .env.example:", templatePresence.missing);
  process.exit(1);
}

if (templateVars.GLOBAL_INFERENCE_CONCURRENCY !== "1") {
  console.error("FAIL: GLOBAL_INFERENCE_CONCURRENCY must equal 1 in .env.example");
  process.exit(1);
}

if (templateVars.MAX_UPLOAD_FILE_BYTES !== "52428800") {
  console.error("FAIL: MAX_UPLOAD_FILE_BYTES must equal 52428800 in .env.example");
  process.exit(1);
}

const activeEnv = fs.existsSync(localEnvPath) ? parseEnvFile(localEnvPath) : {};
const activePresence = checkEnvPresence(activeEnv, requiredKeys);

const summary = {
  templatePath: ".env.example",
  templateKeyCount: requiredKeys.length,
  requiredCoreOk: templatePresence.ok,
  localEnvExists: fs.existsSync(localEnvPath),
  localEnvPresentKeys: activePresence.presentCount,
  localEnvMissingKeysCount: activePresence.missing.length,
};

console.log(JSON.stringify(summary, null, 2));
