#!/usr/bin/env node
/**
 * PayWaka Sanctions List Ingestion Utility (UN Security Council Consolidated List + Nigeria Lists).
 *
 * Defaults to DRY-RUN mode (zero Firestore writes) unless `--apply` is specified.
 *
 * Usage:
 *   node scripts/syncSanctionsList.mjs [--emulator] [--file path.xml|json] [--source un|nigeria|custom] [--live] [--apply]
 */

import fs from "node:fs/promises";
import crypto from "node:crypto";
import admin from "firebase-admin";
import {
  normalizeSanctionsDob,
  normalizeSanctionsName,
} from "../functions/compliance/sanctionsService.js";

const UN_CONSOLIDATED_XML_URL =
  "https://scsanctions.un.org/resources/xml/en/consolidated.xml";

function decodeXmlEntities(text) {
  return String(text || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function extractTagValue(block, tagName) {
  const re = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, "i");
  const m = re.exec(block);
  return m ? decodeXmlEntities(m[1].trim()) : "";
}

function extractAllBlocks(block, tagName) {
  const re = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, "gi");
  const matches = [];
  let m;
  while ((m = re.exec(block)) !== null) {
    matches.push(m[1]);
  }
  return matches;
}

/**
 * Parses UN Security Council Consolidated XML `<INDIVIDUAL>` blocks into raw record objects.
 */
export function parseUnConsolidatedXml(xmlText) {
  const individuals = extractAllBlocks(String(xmlText || ""), "INDIVIDUAL");
  const records = [];

  for (const block of individuals) {
    const dataId = extractTagValue(block, "DATAID");
    const refNum = extractTagValue(block, "REFERENCE_NUMBER");
    const first = extractTagValue(block, "FIRST_NAME");
    const second = extractTagValue(block, "SECOND_NAME");
    const third = extractTagValue(block, "THIRD_NAME");
    const fourth = extractTagValue(block, "FOURTH_NAME");

    const primaryName = [first, second, third, fourth].filter(Boolean).join(" ").trim();
    if (!primaryName) continue;

    const aliases = [];
    for (const aliasBlock of extractAllBlocks(block, "INDIVIDUAL_ALIAS")) {
      const aliasName = extractTagValue(aliasBlock, "ALIAS_NAME");
      if (aliasName) aliases.push(aliasName);
    }

    const dobs = [];
    for (const dobBlock of extractAllBlocks(block, "INDIVIDUAL_DATE_OF_BIRTH")) {
      const exactDate = extractTagValue(dobBlock, "DATE");
      const normalized = normalizeSanctionsDob(exactDate);
      if (normalized) dobs.push(normalized);
    }

    records.push({
      externalId: dataId || refNum || "",
      primaryName,
      aliases,
      dobs,
      listSource: "UN_CONSOLIDATED",
    });
  }

  return records;
}

/**
 * Normalizes raw JSON or XML records into deterministic `sanctions_entries` documents.
 */
export function normalizeSanctionsRecords(records = [], defaultSource = "CUSTOM") {
  const normalized = [];

  for (const item of Array.isArray(records) ? records : []) {
    const primaryName = String(
      item?.primaryName ||
        item?.name ||
        [item?.firstName, item?.middleName, item?.lastName].filter(Boolean).join(" ") ||
        "",
    ).trim();

    const normalizedName = normalizeSanctionsName(primaryName);
    if (!normalizedName) continue;

    const aliasList = Array.isArray(item?.aliases) ? item.aliases : [];
    const normalizedAliases = Array.from(
      new Set(aliasList.map((a) => normalizeSanctionsName(a)).filter((a) => a && a !== normalizedName)),
    );

    const rawDobs = Array.isArray(item?.dobs)
      ? item.dobs
      : item?.dob
        ? [item.dob]
        : [];
    const dobs = Array.from(
      new Set(rawDobs.map((d) => normalizeSanctionsDob(d)).filter(Boolean)),
    );

    const listSource = String(item?.listSource || defaultSource || "CUSTOM")
      .trim()
      .toUpperCase();
    const externalId = String(item?.externalId || item?.id || "").trim();
    const entryHash = crypto
      .createHash("sha256")
      .update(`${listSource}:${externalId || normalizedName}:${dobs.join(",")}`)
      .digest("hex")
      .slice(0, 24);
    const entryId = `sanc_${entryHash}`;

    normalized.push({
      entryId,
      listSource,
      externalId: externalId || null,
      primaryName,
      normalizedName,
      normalizedAliases,
      dobs,
    });
  }

  return normalized;
}

export async function syncSanctionsList({
  db,
  admin: adminSdk = admin,
  records = [],
  defaultSource = "UN_CONSOLIDATED",
  apply = false,
} = {}) {
  const normalized = normalizeSanctionsRecords(records, defaultSource);
  if (!apply) {
    return {
      dryRun: true,
      parsedCount: normalized.length,
      writtenCount: 0,
      sampleIds: normalized.slice(0, 5).map((r) => r.entryId),
    };
  }

  let writtenCount = 0;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
    const chunk = normalized.slice(i, i + CHUNK_SIZE);
    const batch = db.batch();
    for (const entry of chunk) {
      const ref = db.collection("sanctions_entries").doc(entry.entryId);
      batch.set(
        ref,
        {
          listSource: entry.listSource,
          externalId: entry.externalId,
          primaryName: entry.primaryName,
          normalizedName: entry.normalizedName,
          normalizedAliases: entry.normalizedAliases,
          dobs: entry.dobs,
          updatedAt: adminSdk.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      writtenCount += 1;
    }
    await batch.commit();
  }

  return {
    dryRun: false,
    parsedCount: normalized.length,
    writtenCount,
  };
}

function parseCliArgs(argv) {
  const opts = { emulator: false, apply: false, live: false, file: "", source: "UN_CONSOLIDATED" };
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--emulator") opts.emulator = true;
    else if (a === "--apply") opts.apply = true;
    else if (a === "--live") opts.live = true;
    else if (a === "--file" && args[i + 1]) opts.file = args[++i];
    else if (a === "--source" && args[i + 1]) opts.source = args[++i];
  }
  return opts;
}

async function runCli() {
  const opts = parseCliArgs(process.argv);
  if (opts.emulator && !process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8085";
  }

  if (!admin.apps.length) {
    admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT || "vtu-site-43118" });
  }
  const db = admin.firestore();

  let rawRecords = [];
  if (opts.file) {
    const content = await fs.readFile(opts.file, "utf8");
    if (content.trim().startsWith("<")) {
      rawRecords = parseUnConsolidatedXml(content);
    } else {
      const parsed = JSON.parse(content);
      rawRecords = Array.isArray(parsed) ? parsed : parsed?.entries || [];
    }
  } else if (opts.live) {
    const unRes = await fetch(UN_CONSOLIDATED_XML_URL);
    if (!unRes.ok) {
      throw new Error(`Failed to fetch UN list: HTTP ${unRes.status}`);
    }
    rawRecords = rawRecords.concat(parseUnConsolidatedXml(await unRes.text()));

    if (process.env.NIGERIA_SANCTIONS_URL) {
      const ngRes = await fetch(process.env.NIGERIA_SANCTIONS_URL);
      if (ngRes.ok) {
        const ngJson = await ngRes.json();
        const ngRows = Array.isArray(ngJson) ? ngJson : ngJson?.entries || [];
        rawRecords = rawRecords.concat(
          ngRows.map((r) => ({ ...r, listSource: r.listSource || "NIGERIA_SANCTIONS" })),
        );
      }
    }
  } else {
    console.log("Provide --file <path> or --live to ingest sanctions entries. Defaulting to 0 entries.");
  }

  const res = await syncSanctionsList({
    db,
    admin,
    records: rawRecords,
    defaultSource: opts.source,
    apply: opts.apply,
  });
  console.log(JSON.stringify(res, null, 2));
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  runCli().catch((err) => {
    console.error("Sanctions sync error:", err);
    process.exit(1);
  });
}
