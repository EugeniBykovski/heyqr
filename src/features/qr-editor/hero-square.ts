import { DEFAULT_DESIGN, type EditorDesign } from "@/entities/qr";

/** HEY-187: the homepage demo: a 44 mm code with its caption on a 60 × 60 mm square (the homepage only). */
export const HERO_SQUARE = { unit: "mm", qr: 44, width: 60, height: 60 } as const;

/**
 * HEY-212: the homepage's first example, a design visitors can picture on their own counter. Deep violet modules,
 * indigo finder frames and centres on lavender, with a bold "Scan me" under the code (outside the quiet zone). Every
 * value is an ordinary editor setting (the HeyQR violet scale, QR data rather than UI tokens), so "Continue designing"
 * opens the same design in the editor, where it can be changed like any other.
 */
export const HERO_LOOK = {
  fg: "#3B22B8",
  eye: "#24137A",
  eyeIn: "#24137A",
  bg: "#F5F3FF",
  pattern: "rounded",
  eyeFrame: "cushion",
  eyeBall: "rounded",
} as const satisfies Partial<EditorDesign>;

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
