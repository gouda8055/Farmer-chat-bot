import { z } from "zod";
import { describe, expect, it } from "vitest";
import { addDays, allowedTransitions, cardTitle, isOverdue, todayIST } from "@/lib/admin/cards";
import { defaultFor, errorsByPath, labelForPath, setIn, unwrapNullable, type JsonSchema } from "@/lib/admin/form";
import { isAdminUser } from "@/lib/admin/roles";
import { CARD_TYPE_KEYS, CARD_TYPES, DiseaseCardBody, SchemeCardBody } from "@/lib/db/schemas";

const diseaseSchema = z.toJSONSchema(DiseaseCardBody, { unrepresentable: "any" }) as JsonSchema;

describe("admin role", () => {
  it("is only granted by app_metadata.role = admin", () => {
    expect(isAdminUser({ app_metadata: { role: "admin" } })).toBe(true);
    expect(isAdminUser({ app_metadata: { role: "editor" } })).toBe(false);
    expect(isAdminUser({ app_metadata: {} })).toBe(false);
    expect(isAdminUser(null)).toBe(false);
  });
});

describe("generated form", () => {
  it("can build a form for every card type", () => {
    for (const t of CARD_TYPE_KEYS) {
      const s = z.toJSONSchema(CARD_TYPES[t].body, { unrepresentable: "any" }) as JsonSchema;
      expect(s.type).toBe("object");
      expect(Object.keys(s.properties ?? {}).length).toBeGreaterThan(3);
    }
  });

  it("starts a new disease card with empty lists and texts, ready to fill", () => {
    const body = defaultFor(diseaseSchema) as Record<string, unknown>;
    expect(body.name).toEqual({});
    expect(body.symptoms).toEqual([]);
    expect(body.etl).toBeNull();
    expect(body.ipm).toEqual({ cultural: [], mechanical: [], biological: [], chemical: [] });
    expect(body.problem_type).toBeUndefined(); // must be chosen, not guessed
    expect(body.notice).toBeUndefined(); // optional field
  });

  it("an empty new card fails validation with clear, field-level errors", () => {
    const r = DiseaseCardBody.safeParse(defaultFor(diseaseSchema));
    expect(r.success).toBe(false);
  });

  it("labels error paths with the field titles people see", () => {
    expect(labelForPath(diseaseSchema, "crop.id")).toBe("Crop › Crop ID");
    expect(labelForPath(diseaseSchema, "ipm.chemical.0.dose_text")).toBe(
      "Integrated pest management (IPM) › Chemical options (only if the registry allows) › #1 › Dose (copied word-for-word from the source)",
    );
    expect(labelForPath(diseaseSchema, "name.kn")).toBe("Problem name › kn");
  });

  it("finds the real schema inside 'X or empty' fields", () => {
    const etl = unwrapNullable(diseaseSchema.properties!.etl);
    expect(etl.nullable).toBe(true);
    expect(etl.schema.title).toBe("Economic threshold level (ETL)");
    expect(etl.schema.properties!.text.widget).toBe("localized");
  });

  it("updates nested values without changing the original", () => {
    const before = { a: { list: [{ x: 1 }] } };
    const after = setIn(before, ["a", "list", 0, "x"], 2);
    expect(after).toEqual({ a: { list: [{ x: 2 }] } });
    expect(before.a.list[0].x).toBe(1);
    expect(setIn({ a: 1, b: 2 }, ["a"], undefined)).toEqual({ b: 2 });
  });

  it("groups errors by field", () => {
    expect(errorsByPath([{ path: "a", message: "x" }, { path: "a", message: "y" }])).toEqual({ a: ["x", "y"] });
  });

  it("marks scheme benefit amounts as numbers", () => {
    const s = z.toJSONSchema(SchemeCardBody, { unrepresentable: "any" }) as JsonSchema;
    const amount = unwrapNullable(s.properties!.benefits.items!.properties!.amounts.items!.properties!.value);
    expect(amount.schema.type).toBe("number");
  });
});

describe("card helpers", () => {
  it("builds titles in each language", () => {
    const body = { name: { en: "Rice blast", kn: "ಬೆಂಕಿ ರೋಗ" }, crop: { id: "paddy", name: { en: "Rice", kn: "ಭತ್ತ" } } };
    expect(cardTitle("disease", body)).toBe("Rice blast (Rice)");
    expect(cardTitle("disease", body, "kn")).toBe("ಬೆಂಕಿ ರೋಗ (ಭತ್ತ)");
    expect(cardTitle("faq", { question: { en: "What is blast?" } })).toBe("What is blast?");
    expect(cardTitle("scheme", { name: { en: "PM-KISAN" } })).toBe("PM-KISAN");
    expect(cardTitle("decision_tree", { crop: "tur", nodes: [{ question: { en: "Wilting?" } }] })).toBe("tur: Wilting?");
    expect(cardTitle("scheme", {})).toBe("Untitled");
  });

  it("works out review dates", () => {
    expect(addDays("2026-12-06", 60)).toBe("2027-02-04");
    expect(isOverdue("2026-12-05", "2026-12-06")).toBe(true);
    expect(isOverdue("2026-12-06", "2026-12-06")).toBe(false);
    expect(isOverdue(null, "2026-12-06")).toBe(false);
    expect(todayIST(new Date("2026-12-05T20:00:00Z"))).toBe("2026-12-06");
  });

  it("offers only the allowed workflow steps", () => {
    expect(allowedTransitions("draft").map((t) => t.to)).toEqual(["reviewed", "archived"]);
    expect(allowedTransitions("draft")[0].needsReviewer).toBe(true);
    expect(allowedTransitions("reviewed").map((t) => t.to)).toEqual(["published", "draft", "archived"]);
    expect(allowedTransitions("published").map((t) => t.to)).not.toContain("reviewed");
    expect(allowedTransitions("archived").map((t) => t.to)).toEqual(["draft"]);
  });
});
