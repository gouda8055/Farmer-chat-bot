import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const root = path.resolve(__dirname, "..");

describe("project setup", () => {
  it("has every folder required by the project rules", () => {
    const required = [
      "app/api",
      "lib/ladder",
      "lib/providers",
      "lib/db",
      "content/regions",
      "content/gold",
      "supabase/migrations",
      "tests",
    ];
    const missing = required.filter((dir) => !existsSync(path.join(root, dir)));
    expect(missing).toEqual([]);
  });

  it("can use Zod to validate data", () => {
    const Language = z.enum(["en", "kn"]);
    expect(Language.safeParse("kn").success).toBe(true);
    expect(Language.safeParse("xx").success).toBe(false);
  });
});

describe("secrets safety", () => {
  it("keeps .env.local out of git", async () => {
    const { execFileSync } = await import("node:child_process");
    const out = execFileSync("git", ["check-ignore", ".env.local"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(out.trim()).toBe(".env.local");
  });

  it("lists every required key in .env.example", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync(path.join(root, ".env.example"), "utf8");
    for (const key of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "SESSION_HASH_SALT",
      "SARVAM_API_KEY",
      "DATA_GOV_IN_API_KEY",
      "CRON_SECRET",
    ]) {
      expect(text).toMatch(new RegExp(`^${key}=$`, "m"));
    }
  });

  it("does not ask for a Gemini key (all AI goes through Sarvam)", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(path.join(root, ".env.example"), "utf8")).not.toMatch(/GEMINI/);
  });
});
