/*
 * HEY-211 Café Kit steps (design HEY-211 · 3–14, Developer handoff §2 "Café Kit order"):
 * landing → link | menu → brand → preview → review → paying → done. The kit remembers the furthest step reached;
 * finished steps can be revisited, later ones are locked.
 */
export const KIT_STEPS = ["link", "menu", "brand", "preview", "review", "done"] as const;
export type KitStep = (typeof KIT_STEPS)[number];
export type KitPath = "link" | "menu";

/** The steps of a path, in order (the stepper shows the first four). */
export const kitStepsFor = (path: KitPath): KitStep[] =>
  path === "menu" ? ["menu", "brand", "preview", "review", "done"] : ["link", "brand", "preview", "review", "done"];

/** The later of two steps of a path (a kit never goes back to an earlier furthest step). */
export function laterStep(path: KitPath, a: string, b: KitStep): KitStep {
  const order = kitStepsFor(path);
  const i = order.indexOf(a as KitStep);
  return i >= order.indexOf(b) ? (order[i] ?? b) : b;
}
