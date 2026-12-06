import { NextResponse } from "next/server";
import { loadKnowledge } from "@/lib/db/knowledge-db";
import { supabaseService } from "@/lib/db/supabase-service";
import { buildMenu, type Menu } from "@/lib/ladder/menu";

/** Crops, schemes and the helpline for the farmer's home screens (published content only). */
export async function GET(request: Request): Promise<NextResponse<Menu | { error: string }>> {
  const url = new URL(request.url);
  const region = (url.searchParams.get("region") ?? process.env.DEFAULT_REGION ?? "ka").slice(0, 3);
  const lang = (url.searchParams.get("lang") ?? "en").slice(0, 3);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  try {
    const kb = await loadKnowledge(supabaseService(), region);
    const language = kb.region.languages.some((l) => l.code === lang) ? lang : "en";
    return NextResponse.json(buildMenu(kb, language), { headers: { "cache-control": "public, max-age=60, s-maxage=300" } });
  } catch (err) {
    console.error("/api/menu: could not load content", err);
    return NextResponse.json({ error: "content_unavailable" }, { status: 503 });
  }
}
