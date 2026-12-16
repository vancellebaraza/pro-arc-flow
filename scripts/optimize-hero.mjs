// Makes the landing page hero images. Run after changing the photo: node scripts/optimize-hero.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const source = ["public/images/hero-team.png", "public/renovations.jpeg"].find(existsSync);
const outDir = "public/images/hero";
const input = readFileSync(source);
const hash = createHash("sha256").update(input).digest("hex").slice(0, 8);
const { width: sourceWidth, height: sourceHeight } = await sharp(input).metadata();

// never upscale: sizes wider than the photo are replaced by its own width
const widths = [...new Set([640, 1024, 1600, 2400].map((w) => Math.min(w, sourceWidth)))];

mkdirSync(outDir, { recursive: true });
for (const file of readdirSync(outDir)) rmSync(`${outDir}/${file}`);

for (const width of widths) {
  const resized = sharp(input).resize({ width });
  await resized.clone().avif({ quality: 52 }).toFile(`${outDir}/hero-${hash}-${width}.avif`);
  await resized.clone().webp({ quality: 74 }).toFile(`${outDir}/hero-${hash}-${width}.webp`);
}

const blur = await sharp(input).resize({ width: 24 }).webp({ quality: 40 }).toBuffer();

writeFileSync(
  "src/lib/heroImage.ts",
  `// Written by scripts/optimize-hero.mjs from ${source}. Do not edit by hand.
export const HERO = {
  base: "/images/hero/hero-${hash}",
  widths: [${widths.join(", ")}],
  width: ${sourceWidth},
  height: ${sourceHeight},
  placeholder: "data:image/webp;base64,${blur.toString("base64")}",
};
`,
);

console.log(source, `${sourceWidth}x${sourceHeight}`, `${Math.round(input.length / 1024)} KB`);
for (const file of readdirSync(outDir)) {
  console.log(file, `${Math.round(readFileSync(`${outDir}/${file}`).length / 1024)} KB`);
}
console.log("placeholder", blur.toString("base64").length, "bytes");
