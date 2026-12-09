// Contact sheet: PNGs side by side, scaled to one height, with captions.
import { Resvg } from "@resvg/resvg-js"; import { readFileSync, writeFileSync } from "node:fs";
const [outFile, ...files] = process.argv.slice(2); const H = 1800;
let x = 0; const parts: string[] = [];
for (const f of files) {
  const b = readFileSync(f), w = b.readUInt32BE(16), h = b.readUInt32BE(20), sw = w * Math.min(1, H / h), sh = h * Math.min(1, H / h);
  parts.push(`<text x="${x + 10}" y="40" font-size="28" fill="#ccc" font-family="Inter">${f.split("/").pop()!.replace(".png", "")}</text><image x="${x}" y="60" width="${sw}" height="${sh}" href="data:image/png;base64,${b.toString("base64")}"/>`);
  x += sw + 30;
}
writeFileSync(outFile, new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${x}" height="${H + 70}"><rect width="100%" height="100%" fill="#333"/>${parts.join("")}</svg>`, { font: { loadSystemFonts: false, fontFiles: [`${import.meta.dir}/fonts/Inter-Regular.ttf`] } }).render().asPng());
