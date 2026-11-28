// Daily quota + single-use tickets, backed by one SQLite Durable Object per UTC day.
// (SQLite-backed Durable Objects are available on the Workers Free plan.)
import { DurableObject } from "cloudflare:workers";

export class QuotaCounter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS usage (k TEXT PRIMARY KEY, n INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS tickets (name TEXT PRIMARY KEY)");
  }

  #get(k) {
    const row = this.sql.exec("SELECT n FROM usage WHERE k = ?", k).toArray()[0];
    return row ? row.n : 0;
  }
  #add(k, d) {
    this.sql.exec(
      "INSERT INTO usage (k, n) VALUES (?, MAX(?, 0)) ON CONFLICT(k) DO UPDATE SET n = MAX(n + ?, 0)",
      k, d, d
    );
  }
  async #ensureCleanup() {
    // Each day's object deletes itself 3 days later, so storage never grows.
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + 3 * 86400_000);
    }
  }

  /** Reserve one analysis for this IP. Limits <= 0 mean "unlimited". */
  async consume(ip, perIp, global) {
    const used = this.#get(`ip:${ip}`);
    const total = this.#get("global");
    if (global > 0 && total >= global) return { ok: false, reason: "global" };
    if (perIp > 0 && used >= perIp) return { ok: false, reason: "ip" };
    this.#add(`ip:${ip}`, 1);
    this.#add("global", 1);
    await this.#ensureCleanup();
    return { ok: true, remaining: perIp > 0 ? perIp - used - 1 : null };
  }

  refund(ip) {
    this.#add(`ip:${ip}`, -1);
    this.#add("global", -1);
    return true;
  }

  /** Atomically claim a ticket so each upload is analysed at most once. */
  async claimTicket(name) {
    const exists = this.sql.exec("SELECT 1 FROM tickets WHERE name = ?", name).toArray().length > 0;
    if (exists) return false;
    this.sql.exec("INSERT INTO tickets (name) VALUES (?)", name);
    await this.#ensureCleanup();
    return true;
  }

  releaseTicket(name) {
    this.sql.exec("DELETE FROM tickets WHERE name = ?", name);
    return true;
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

export function dayStub(env, ms = Date.now()) {
  const day = new Date(ms).toISOString().slice(0, 10);
  return env.QUOTA.get(env.QUOTA.idFromName(`day:${day}`));
}
