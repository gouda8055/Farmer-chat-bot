/**
 * What the farmer's home, crop and scheme screens list: only PUBLISHED content
 * (safety rule 6), with names in the chosen language. No AI is involved.
 */
import { pick } from "./text";
import type { Knowledge } from "./types";

export type MenuCrop = { id: string; name: string; name_en: string };
export type MenuScheme = { id: string; name: string; name_en: string; level: "central" | "state" | "district"; active: boolean; benefit: string };
export type Menu = {
  region: string;
  languages: string[];
  crops: MenuCrop[];
  /** Problems that can happen in any crop (e.g. nutrient shortages). */
  any_crop: { id: string; name: string; name_en: string }[];
  schemes: MenuScheme[];
  helpline: { name: string; number: string };
};

/** The farmers' advice helpline (Kisan Call Centre first: toll-free advice line). */
export function adviceHelpline(kb: Knowledge, language: string): { name: string; number: string } {
  const list = kb.region.helplines;
  const h = list.find((x) => x.type === "agri_advice" && x.toll_free) ?? list.find((x) => x.type === "agri_advice") ?? list[0];
  return h ? { name: pick(h.name, language), number: h.number } : { name: "Kisan Call Centre", number: "1800-180-1551" };
}

export function buildMenu(kb: Knowledge, language: string): Menu {
  const cropIds = [
    ...new Set([...kb.trees.map((t) => t.body.trigger.crop ?? t.body.crop), ...kb.diseases.map((d) => d.body.crop.id)]),
  ].filter((c): c is string => !!c && c !== "any");
  // Region's priority crops first, then the rest in the order found.
  const order = (id: string) => {
    const i = kb.region.crops_priority.indexOf(id);
    return i === -1 ? 999 : i;
  };
  cropIds.sort((a, b) => order(a) - order(b));
  const crops = cropIds.map((id) => {
    const name = kb.crops.find((c) => c.id === id)?.name ?? kb.diseases.find((d) => d.body.crop.id === id)?.body.crop.name;
    return { id, name: name ? pick(name, language) : id, name_en: name ? pick(name, "en") : id };
  });
  const schemes = kb.schemes.map((s) => ({
    id: s.id,
    name: pick(s.body.name, language),
    name_en: pick(s.body.name, "en"),
    level: s.body.level,
    active: s.body.scheme_status === "active",
    benefit: s.body.benefits[0] ? pick(s.body.benefits[0].text, language) : "",
  }));
  return {
    region: kb.region.code,
    languages: kb.region.languages.map((l) => l.code),
    crops,
    any_crop: kb.diseases
      .filter((d) => d.body.crop.id === "any")
      .map((d) => ({ id: d.id, name: pick(d.body.name, language), name_en: pick(d.body.name, "en") })),
    schemes,
    helpline: adviceHelpline(kb, language),
  };
}
