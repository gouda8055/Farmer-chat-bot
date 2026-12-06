import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { JsonSchema } from "./form";

export type RegionOption = { code: string; name: string; languages: { code: string; name: string }[] };

/** Regions with their languages (names come from the region pack). */
export async function loadRegions(supabase: SupabaseClient): Promise<RegionOption[]> {
  const { data } = await supabase.from("regions").select("code, name, languages, config").order("code");
  return (data ?? []).map((r) => {
    const packLangs = (r.config?.languages ?? []) as { code: string; name: string }[];
    const name = (r.name?.en ?? Object.values(r.name ?? {})[0] ?? r.code) as string;
    return {
      code: r.code as string,
      name,
      languages: (r.languages as string[]).map((code) => ({
        code,
        name: packLangs.find((l) => l.code === code)?.name ?? code,
      })),
    };
  });
}

/** The JSON Schema the admin form is built from (as plain data, so it can be sent to the browser). */
export function formSchema(schema: z.ZodType): JsonSchema {
  return JSON.parse(JSON.stringify(z.toJSONSchema(schema, { unrepresentable: "any" }))) as JsonSchema;
}
