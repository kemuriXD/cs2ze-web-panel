import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const installerPath = path.resolve(here, "../../../scripts/install-mods.sh");

test("installer uses current CS2 warmup controls", async () => {
  const installer = await fs.readFile(installerPath, "utf8");

  assert.doesNotMatch(installer, /printf 'mp_do_warmup_period|set_gamemode_cvar mp_do_warmup_period/);
  assert.doesNotMatch(installer, /printf 'mp_warmuptime 0|set_gamemode_cvar mp_warmuptime 0/);
  assert.match(installer, /printf 'mp_warmup_offline_enabled 0/);
  assert.match(installer, /printf 'mp_warmup_online_enabled 0/);
  assert.match(installer, /printf 'mp_warmup_end/);
  assert.match(installer, /append_gamemode_command mp_warmup_end/);
  assert.match(installer, /ensure_trailing_newline "\$file"/);
  assert.match(installer, /-e "s\/\$\{setting\}/);
  assert.match(installer, /sv_falldamage_scale %s.*ZE_FALL_DAMAGE_SCALE:-0/);
  assert.match(installer, /mp_buytime %s.*ZE_BUY_TIME:-9999999/);
  assert.match(installer, /mp_buy_anywhere %s.*ZE_BUY_ANYWHERE:-1/);
  assert.match(installer, /mp_weapons_allow_typecount %s.*ZE_WEAPON_BUY_LIMIT:--1/);
  assert.match(installer, /ammo_grenade_limit_default %s.*ZE_GRENADE_BUY_LIMIT:-2/);
});

test("installer syncs the ZombieReborn weapon and hitgroup settings in the installed format", async () => {
  const installer = await fs.readFile(installerPath, "utf8");

  assert.match(installer, /sync_zr_keyvalue_config weapons/);
  assert.match(installer, /sync_zr_keyvalue_config hitgroups/);
  assert.ok(installer.includes('[ ! -f "$zr_target/$name.jsonc.example" ]'));
  assert.ok(installer.includes('copy_managed_config "$zr_source/$name.jsonc" "$zr_target/$name.jsonc"'));
  assert.ok(installer.includes('copy_managed_config "$zr_source/$name.cfg" "$zr_target/$name.cfg"'));
});

test("repository ZombieReborn JSONC defaults are valid JSONC objects", async () => {
  const { parse } = await import("jsonc-parser");
  const zrDir = path.resolve(here, "../../../config/cs2fixes/zr");
  for (const name of ["weapons", "hitgroups"]) {
    const errors = [];
    const value = parse(await fs.readFile(path.join(zrDir, `${name}.jsonc`), "utf8"), errors, { allowTrailingComma: true });
    assert.deepEqual(errors, [], `${name}.jsonc is not valid JSONC`);
    assert.ok(Object.keys(value).length > 0, `${name}.jsonc has no entries`);
    for (const [entry, settings] of Object.entries(value)) {
      assert.equal(typeof settings, "object", `${name}.jsonc entry ${entry} is not an object`);
    }
  }
});

test("installer syncs EntWatch map configs and writes its toggle", async () => {
  const installer = await fs.readFile(installerPath, "utf8");

  assert.ok(installer.includes('cp -a "$config_source/cs2fixes/entwatch/." "$csgo_dir/addons/cs2fixes/configs/entwatch/"'));
  assert.ok(installer.includes("printf 'entwatch_enable %s\\n' \"${CS2FIXES_ENTWATCH_ENABLE:-0}\""));
});

test("installer persists the configured bot convars instead of disabling bots", async () => {
  const installer = await fs.readFile(installerPath, "utf8");

  assert.match(installer, /printf 'bot_quota %s\\n' "\$\{CS2_BOT_QUOTA:-0\}"/);
  assert.match(installer, /printf 'bot_quota_mode %s\\n' "\$\{CS2_BOT_QUOTA_MODE:-fill\}"/);
  assert.match(installer, /printf 'bot_difficulty %s\\n' "\$CS2_BOT_DIFFICULTY"/);
  assert.doesNotMatch(installer, /printf 'bot_quota 0\\n'/);
});
