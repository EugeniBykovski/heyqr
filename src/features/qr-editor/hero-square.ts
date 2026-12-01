import { DEFAULT_DESIGN, type EditorDesign } from "@/entities/qr";

/** HEY-187: the homepage demo: a 44 mm code with its caption on a 60 × 60 mm square (the homepage only). */
export const HERO_SQUARE = { unit: "mm", qr: 44, width: 60, height: 60 } as const;

/**
 * HEY-217: the homepage's first example, a print-style "Scan me" sticker: a large dark graphite code with rounded finder
 * frames on a warm-white panel and a clear quiet zone. Every value is an ordinary editor setting (QR data, not UI
 * tokens), so "Continue designing" opens the same code and caption in the editor. The graphite shell, the dotted
 * divider and the white caption footer are the homepage's presentation around it (see QuickStart), so the 60 × 60 mm
 * preset keeps its size.
 */
export const HERO_LOOK = {
  fg: "#24262B",
  eye: "#24262B",
  eyeIn: "#24262B",
  bg: "#FBF7F0",
  pattern: "rounded",
  eyeFrame: "rounded",
  eyeBall: "rounded",
} as const satisfies Partial<EditorDesign>;

/** Whether a design still has the example's look (the sticker shell is drawn only around that). */
export function isHeroLook(d: EditorDesign): boolean {
  return (
    (Object.keys(HERO_LOOK) as (keyof typeof HERO_LOOK)[]).every((k) => d[k] === HERO_LOOK[k]) &&
    d.preset === "caption" &&
    d.logo.kind === "none" &&
    !d.border &&
    d.size?.unit === HERO_SQUARE.unit &&
    d.size.qr === HERO_SQUARE.qr &&
    d.size.width === HERO_SQUARE.width &&
    d.size.height === HERO_SQUARE.height
  );
}

/** The design the homepage hero starts from: square QR + caption, a bold scan line under the code. */
export const heroDesign = (caption: string): EditorDesign => ({
  ...DEFAULT_DESIGN,
  ...HERO_LOOK,
  preset: "caption",
  caption,
  captionWeight: 700,
  captionSize: 18,
  captionColor: HERO_LOOK.fg,
  size: HERO_SQUARE,
});
