import { readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
const allowed = new Set([
  "build-info.json",
  "favicon.svg",
  "icons/eureka/apple-touch-icon.png",
  "icons/eureka/favicon.ico",
  "icons/eureka/icon-192.png",
  "icons/eureka/icon-512.png",
  "icons/eureka/icon-maskable-192.png",
  "icons/eureka/icon-maskable-512.png",
  "icons/undercurrent/favicon.svg",
  "icons/undercurrent/icon-180.png",
  "icons/undercurrent/icon-192.png",
  "icons/undercurrent/icon-512.png",
  "index.html",
  "eureka-maintenance.webp",
  "install-worker.js",
  "legal/contact.html",
  "legal/disclaimer.html",
  "legal/index.html",
  "legal/privacy.html",
  "legal/terms.html",
  "manifest.webmanifest",
  "methodology.html",
  "philosophy.html",
  "rights.html",
  "robots.txt",
  "site.css",
  "site.js",
  "sitemap.xml"
]);
export function checkPublicBoundary(root) {
  const walk = (relative = "") => {
    const dir = join(root, "public", relative);
    if (lstatSync(dir).isSymbolicLink()) throw new Error("Public boundary: symbolic link " + relative);
    for (const name of readdirSync(dir)) {
      const rel = relative ? relative + "/" + name : name;
      const stat = lstatSync(join(root, "public", rel));
      if (stat.isSymbolicLink()) throw new Error("Public boundary: symbolic link " + rel);
      if (stat.isDirectory()) { walk(rel); continue; }
      if (!stat.isFile() || !allowed.has(rel)) throw new Error("Public boundary: unreviewed asset " + rel);
    }
  };
  walk();
}
