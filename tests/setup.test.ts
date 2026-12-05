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
