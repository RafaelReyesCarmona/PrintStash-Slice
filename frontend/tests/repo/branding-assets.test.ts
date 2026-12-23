/*
 * Published assets share the PrintStash Slice emblem: the "P" with the orca,
 * nozzle and woven layers. Every raster is embedded in its SVG wrapper so the
 * favicon, PWA icon and extension icon stay identical.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const readme = readFileSync(resolve(root, "../README.md"), "utf8");

describe("favicons", () => {
  it.each(["light", "dark"])("embeds the emblem in the %s icon", (theme) => {
    const asset = readFileSync(resolve(root, `public/icon-${theme}.svg`), "utf8");
    expect(asset).toContain('aria-label="PrintStash Slice"');
    expect(asset).toContain("data:image/png;base64,");
    expect(asset.match(/<image\b/g)).toHaveLength(1);
  });

  it("uses one emblem for both themes", () => {
    const light = readFileSync(resolve(root, "public/icon-light.svg"), "utf8");
    const dark = readFileSync(resolve(root, "public/icon-dark.svg"), "utf8");
    expect(light).toEqual(dark);
  });
});

describe("PrintStash Slice emblem", () => {
  it.each([
    "public/logo.svg",
    "public/logo-dark.svg",
    "public/icon-maskable.svg",
    "../browser-extension/icon.svg",
  ])("is named PrintStash Slice in %s", (path) => {
    const asset = readFileSync(resolve(root, path), "utf8");
    expect(asset).toContain('aria-label="PrintStash Slice"');
    expect(asset).toContain("data:image/");
  });

  it.each([16, 32, 48, 128])("exports a square %i px extension icon", (size) => {
    const icon = readFileSync(resolve(root, `../browser-extension/icon-${size}.png`));
    expect(icon.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(icon.readUInt32BE(16)).toBe(size);
    expect(icon.readUInt32BE(20)).toBe(size);
  });

  it("serves the in-app mark as a square PNG", () => {
    const mark = readFileSync(resolve(root, "public/brand-mark.png"));
    expect(mark.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(mark.readUInt32BE(16)).toBe(mark.readUInt32BE(20));
  });

  it("serves the login artwork as a JPEG", () => {
    const artwork = readFileSync(resolve(root, "public/logo-square.jpg"));
    expect(artwork.subarray(0, 2).toString("hex")).toBe("ffd8");
  });
});

describe("Docker icon", () => {
  it("provides the existing square brand mark as a public PNG", () => {
    const icon = readFileSync(resolve(root, "public/logo.png"));
    const extensionIcon = readFileSync(resolve(root, "../browser-extension/icon-128.png"));

    expect(icon.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(icon.readUInt32BE(16)).toBe(128);
    expect(icon.readUInt32BE(20)).toBe(128);
    expect(icon).toEqual(extensionIcon);
  });
});

describe("README logo", () => {
  it("displays the project name once at the top", () => {
    expect(readme).toContain('alt="PrintStash Slice"');
    expect(readme).not.toMatch(/^# PrintStash( Slice)?\s*$/m);
  });

  it("renders the slogan as a text heading in the README banner", () => {
    const banner = readme.match(/^<div align="center">\r?\n([\s\S]*?)^<\/div>/m)?.[1];
    expect(banner).toMatch(/^### [\p{L}\p{N}][^\r\n]*$/mu);
  });

  it.each([
    ["light", "screenshots/printstash-slice-logo-wide.jpg"],
    ["dark", "screenshots/printstash-slice-logo-wide-dark.jpg"],
  ])("shows a logo only in %s mode that exists in the repository", (theme, file) => {
    expect(readme).toContain(`src="${file}#gh-${theme}-mode-only"`);
    const asset = readFileSync(resolve(root, "..", file));
    expect(asset.subarray(0, 2).toString("hex")).toBe("ffd8");
  });
});

describe("README badges", () => {
  const badges = Array.from(
    readme.matchAll(/\[!\[[^\n]+\]\((https:\/\/img\.shields\.io\/[^)\n]+)\)\]/g),
    ([, url]) => new URL(url),
  );

  it("uses the same rounded style across the badge row", () => {
    expect(badges).toHaveLength(3);
    expect(new Set(badges.map((badge) => badge.searchParams.get("style")))).toEqual(
      new Set(["flat"]),
    );
  });

  it("links the fork to the original project", () => {
    expect(readme).toContain("https://github.com/xiao-villamor/PrintStash");
    expect(badges.map((badge) => badge.pathname).join("\n")).toContain("fork");
  });
});
