// A plain-text record of what was done in the panel, one JSON line per
// action in a file per month. Other tools on the host can follow it without
// access to the panel's database. Secret values are never written.

import fs from "node:fs";
import path from "node:path";
import { ENV_SCHEMA_BY_KEY, requiresRestart } from "@cs2ze/shared";
import { config } from "./config.js";

export interface ActivityChange {
  key: string;
  label: string;
  /** Null for a secret, or for a value that was not set. */
  before: string | null;
  after: string | null;
  secret?: true;
  /** The change only takes effect after a restart. */
  restart?: true;
}

export interface ActivityRecord {
  v: 1;
  at: string;
  user: string | null;
  action: string;
  target: string | null;
  detail: string | null;
  changes?: ActivityChange[];
}

export const activityDir = path.join(config.dataDir, "activity");

/** Signing in and out is routine and stays in the database only. */
const NOT_RECORDED = new Set(["auth.login", "auth.logout"]);
const MAX_TEXT = 300;
const MAX_CHANGES = 100;

function clip(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const characters = Array.from(value);
  return characters.length > MAX_TEXT ? characters.slice(0, MAX_TEXT).join("") : value;
}

/**
 * Settings that are not marked secret but can hold one: free-form launch
 * arguments and cvar lines, links that may carry a login, and addresses.
 * Like secrets, they are recorded as changed without their values.
 */
const SENSITIVE_KEY = /(_ARGS|_EXTRA_CFG|_URL|_ADDR|_IP|STEAMID|TOKEN)$/;

function hidden(key: string): boolean {
  const spec = ENV_SCHEMA_BY_KEY[key];
  // A key the panel does not know cannot be judged, so its value is not written either.
  return !spec || spec.secret === true || spec.type === "password" || SENSITIVE_KEY.test(key);
}

/** What a settings save changed, with the labels the settings page shows. */
export function envChanges(before: Record<string, string | undefined>, changes: Record<string, string>): ActivityChange[] {
  return Object.keys(changes)
    .sort()
    .slice(0, MAX_CHANGES)
    .map((key) => {
      const spec = ENV_SCHEMA_BY_KEY[key];
      const change: ActivityChange = { key, label: spec?.label ?? key, before: null, after: null };
      if (hidden(key)) change.secret = true;
      else {
        change.before = clip(before[key]);
        change.after = clip(changes[key]);
      }
      if (requiresRestart(key)) change.restart = true;
      return change;
    });
}

/** The record for one action, or null for an action that is not recorded. */
export function activityRecord(
  at: Date,
  username: string | null,
  action: string,
  target?: string | null,
  detail?: string | null,
  changes?: ActivityChange[],
): ActivityRecord | null {
  if (NOT_RECORDED.has(action)) return null;
  // Sign-in records hold an address, and a failed one may hold a password
  // typed into the name field: neither leaves the database.
  const personal = action.startsWith("auth.");
  // A console record keeps the command's name only, whatever was typed after it.
  const shownTarget = action === "rcon.exec" ? (/^[A-Za-z0-9_.+-]*/.exec(target ?? "")?.[0] ?? "") : target;
  // The start of a server job carries the full command line with host paths.
  const jobStart = /^server\.[a-z]+$/.test(action);
  const record: ActivityRecord = {
    v: 1,
    at: at.toISOString(),
    user: clip(username),
    action,
    target: personal ? null : clip(shownTarget),
    detail: personal || jobStart ? null : clip(detail),
  };
  if (changes?.length) record.changes = changes;
  return record;
}

/** Adds the record to this month's file. A failure never stops the action itself. */
export function appendActivity(record: ActivityRecord | null, dir: string = activityDir): void {
  if (!record) return;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(path.join(dir, `${record.at.slice(0, 7)}.jsonl`), `${JSON.stringify(record)}\n`, { mode: 0o600 });
  } catch (error) {
    console.error(`activity record not written: ${error instanceof Error ? error.message : String(error)}`);
  }
}
