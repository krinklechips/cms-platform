// Synced into the CMS by scripts/sync-website-text-registry.mjs.
const websiteImageOrigins = new Set([
  "https://roomchang.com",
  "https://pub-2b835c19d8644293b271deaeb97352b1.r2.dev",
]);

/** The same field allowlist applies before storage and before rendering a CMS override. */
export function isWebsiteTextUrl(value: string, schemes: readonly string[], image = false): boolean {
  const unsafe = /[\u0000-\u001f\u007f\\]/u;
  if (!value || /\s/u.test(value) || unsafe.test(value)) return false;
  try {
    let decoded = value;
    const checkPath = image || value.startsWith("/");
    // Decode to detect concealed control characters and ambiguous relative/asset paths.
    for (let i = 0; i < 5; i++) {
      if (checkPath && /%2f|%5c/i.test(decoded)) return false;
      if (!/%[a-f0-9]{2}/i.test(decoded)) break;
      const next = decodeURIComponent(decoded);
      if (unsafe.test(next) || i === 4) return false;
      decoded = next;
    }
    if (value.startsWith("/")) {
      const pathname = decoded.split(/[?#]/, 1)[0];
      return schemes.includes("relative") &&
        !decoded.startsWith("//") &&
        !pathname.split("/").some(part => part === "." || part === "..") &&
        !(image && /^\/api\/media\/file(?:\/|$)/i.test(pathname));
    }

    if (value.startsWith("https://")) {
      const url = new URL(value);
      return schemes.includes("https") && Boolean(url.hostname) && !url.username && !url.password &&
        (!image || websiteImageOrigins.has(url.origin));
    }

    if (image) return false;
    if (value.startsWith("tel:")) return schemes.includes("tel") && /^tel:\+?\d{3,20}$/.test(value);
    if (value.startsWith("mailto:")) {
      return schemes.includes("mailto") && /^mailto:[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value);
    }
    return schemes.includes("weixin") && /^weixin:\/\/dl\/chat\?[a-z0-9_-]+$/i.test(value);
  } catch {
    return false;
  }
}
