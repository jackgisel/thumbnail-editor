import { describe, expect, it } from "vitest";
import { routeJob } from "../lib/analyzer";
import { IMPORT_USER_AGENT, checkImportUrl, fetchImage, readCapped } from "../lib/fetch-image";
import { readImageSize } from "../lib/image-size";
import { mergePhotoTags, normalizePhotoAnalysis } from "../lib/photo-analysis";
import { parseImportRequest } from "../lib/photo-ingest";
import { parseCutoutBox, parsePhotoPatch, readPngHeader } from "../lib/photos-repo";
import { type PhotoRow, toPhoto, toPhotoBox } from "../lib/rows";
import { commonsThumb, normalizeOpenverse, normalizeWikimedia, openverseLicense, stripHtml, stripTracking } from "../lib/web-photos";

describe("checkImportUrl", () => {
  it("accepts public http(s) URLs", () => {
    expect(checkImportUrl("https://upload.wikimedia.org/a.jpg").hostname).toBe("upload.wikimedia.org");
    expect(checkImportUrl("http://live.staticflickr.com/x.jpg").protocol).toBe("http:");
  });
  it.each([
    "file:///etc/passwd",
    "ftp://example.com/a.jpg",
    "data:image/png;base64,AAAA",
    "http://localhost/a.jpg",
    "http://foo.localhost/a.jpg",
    "http://printer.local/a.jpg",
    "http://metadata.google.internal/x",
    "http://intranet/a.jpg",
    "http://127.0.0.1/a.jpg",
    "http://2130706433/a.jpg", // 127.0.0.1 as an integer
    "http://0x7f000001/a.jpg",
    "http://0.0.0.0/a.jpg",
    "http://10.1.2.3/a.jpg",
    "http://172.20.0.1/a.jpg",
    "http://192.168.1.10/a.jpg",
    "http://169.254.169.254/latest/meta-data",
    "http://100.64.0.1/a.jpg",
    "http://[::1]/a.jpg",
    "http://[fd00::1]/a.jpg",
    "http://[fe80::1]/a.jpg",
    "http://[::ffff:127.0.0.1]/a.jpg",
    "https://user:pass@example.com/a.jpg",
    "https://example.com:8443/a.jpg",
    "not a url",
  ])("rejects %s", (url) => {
    expect(() => checkImportUrl(url)).toThrow();
  });
  it("allows public IPs", () => {
    expect(checkImportUrl("http://93.184.216.34/a.jpg").hostname).toBe("93.184.216.34");
  });
});

const PNG_1x1 = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

describe("fetchImage", () => {
  it("follows redirects with checks on each hop and sends the user agent", async () => {
    const seen: { url: string; ua: string | null }[] = [];
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      seen.push({ url, ua: new Headers(init?.headers).get("user-agent") });
      if (url.endsWith("/start")) return new Response(null, { status: 302, headers: { location: "/final.png" } });
      return new Response(PNG_1x1, { headers: { "content-type": "image/png" } });
    }) as typeof fetch;
    const img = await fetchImage("https://example.com/start", { fetcher });
    expect(img.contentType).toBe("image/png");
    expect(img.url).toBe("https://example.com/final.png");
    expect(seen.map((s) => s.url)).toEqual(["https://example.com/start", "https://example.com/final.png"]);
    expect(seen[0].ua).toBe(IMPORT_USER_AGENT);
    expect(IMPORT_USER_AGENT).not.toMatch(/@|mailto/);
  });
  it("blocks a redirect to a private address", async () => {
    const fetcher = (async () => new Response(null, { status: 301, headers: { location: "http://169.254.169.254/" } })) as typeof fetch;
    await expect(fetchImage("https://example.com/a", { fetcher })).rejects.toThrow(/private/);
  });
  it("stops after 3 redirects", async () => {
    let n = 0;
    const fetcher = (async () => new Response(null, { status: 302, headers: { location: `/r${++n}` } })) as typeof fetch;
    await expect(fetchImage("https://example.com/a", { fetcher })).rejects.toThrow(/too many redirects/);
    expect(n).toBe(4);
  });
  it("rejects non-images", async () => {
    const fetcher = (async () => new Response("<html>hello there, not an image</html>")) as typeof fetch;
    await expect(fetchImage("https://example.com/a", { fetcher })).rejects.toThrow(/unsupported image type/);
  });
  it("caps the streamed size", async () => {
    const stream = new Response(new Uint8Array(2048)).body;
    await expect(readCapped(stream, 1024)).rejects.toThrow(/too large/);
  });
});

describe("web photo normalisation", () => {
  const openverse = {
    result_count: 240,
    page_count: 12,
    page: 1,
    results: [
      {
        title: "Surprised !",
        foreign_landing_url: "https://www.flickr.com/photos/62586117@N05/15319561035",
        url: "https://live.staticflickr.com/5577/15319561035_a59aee3cd7_b.jpg",
        creator: "Neil. Moralee",
        license: "by-sa",
        license_version: "2.0",
        source: "flickr",
        filetype: null,
        filesize: null,
        mature: false,
        height: 1024,
        width: 637,
        thumbnail: "https://api.openverse.org/v1/images/94556a5c/thumb/",
      },
      { title: "svg", url: "https://example.com/a.svg", filetype: "svg", license: "cc0" },
      { title: "mature", url: "https://example.com/m.jpg", mature: true, license: "cc0" },
      { title: "no url" },
    ],
  };
  it("normalises Openverse", () => {
    const list = normalizeOpenverse(openverse, 1);
    expect(list.hasMore).toBe(true);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toEqual({
      provider: "openverse",
      title: "Surprised !",
      thumbnailUrl: "https://api.openverse.org/v1/images/94556a5c/thumb/",
      url: "https://live.staticflickr.com/5577/15319561035_a59aee3cd7_b.jpg",
      sourcePage: "https://www.flickr.com/photos/62586117@N05/15319561035",
      license: "CC BY-SA 2.0",
      attribution: "Neil. Moralee via flickr",
      width: 637,
      height: 1024,
    });
    expect(normalizeOpenverse({ page_count: 1, results: [] }, 1).hasMore).toBe(false);
    expect(normalizeOpenverse(null, 2).items).toEqual([]);
  });
  it("formats Openverse licenses", () => {
    expect(openverseLicense("cc0", "1.0")).toBe("CC0 1.0");
    expect(openverseLicense("pdm", null)).toBe("Public Domain Mark 1.0");
    expect(openverseLicense("by", "4.0")).toBe("CC BY 4.0");
  });

  const commons = {
    continue: { gsroffset: 20, continue: "gsroffset||" },
    query: {
      pages: [
        {
          title: "File:Jon Taffer.jpg",
          index: 2,
          imageinfo: [
            {
              size: 5589506,
              width: 2637,
              height: 2204,
              thumburl: "https://thumb.wikimedia.org/a/960px-Jon_Taffer.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo",
              url: "https://upload.wikimedia.org/wikipedia/commons/8/82/Jon_Taffer.jpg?utm_source=commons.wikimedia.org",
              descriptionurl: "https://commons.wikimedia.org/wiki/File:Jon_Taffer.jpg",
              mime: "image/jpeg",
              extmetadata: {
                ObjectName: { value: "Jon Taffer" },
                Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Gage">Gage Skidmore</a> &amp; friends' },
                LicenseShortName: { value: "CC BY-SA 2.0" },
              },
            },
          ],
        },
        {
          title: "File:Jon-Taffer (cropped).jpg",
          index: 1,
          imageinfo: [
            {
              size: 1466541,
              width: 2220,
              height: 2900,
              url: "https://upload.wikimedia.org/d/da/Jon-Taffer_%28cropped%29.jpg",
              descriptionurl: "https://commons.wikimedia.org/wiki/File:Jon-Taffer_(cropped).jpg",
              mime: "image/jpeg",
              extmetadata: { LicenseShortName: { value: "CC0" } },
            },
          ],
        },
        { title: "File:Logo.svg", index: 3, imageinfo: [{ url: "https://upload.wikimedia.org/logo.svg", mime: "image/svg+xml" }] },
        { title: "File:Scan.tif", index: 4, imageinfo: [{ url: "https://upload.wikimedia.org/scan.tif", mime: "image/tiff" }] },
      ],
    },
  };
  it("normalises Wikimedia Commons in search order with clean attribution", () => {
    const list = normalizeWikimedia(commons, 1);
    expect(list.hasMore).toBe(true);
    expect(list.items.map((i) => i.title)).toEqual(["Jon-Taffer (cropped)", "Jon Taffer"]);
    const [cropped, taffer] = list.items;
    expect(cropped.attribution).toBe("Unknown author via Wikimedia Commons");
    expect(cropped.thumbnailUrl).toBe(cropped.url);
    expect(taffer).toMatchObject({
      provider: "wikimedia",
      license: "CC BY-SA 2.0",
      attribution: "Gage Skidmore & friends via Wikimedia Commons",
      url: "https://upload.wikimedia.org/wikipedia/commons/8/82/Jon_Taffer.jpg",
      thumbnailUrl: "https://thumb.wikimedia.org/a/960px-Jon_Taffer.jpg",
      sourcePage: "https://commons.wikimedia.org/wiki/File:Jon_Taffer.jpg",
      width: 2637,
      height: 2204,
    });
    expect(normalizeWikimedia({ query: { pages: [] } }, 1).hasMore).toBe(false);
  });

  it("imports very large Commons originals as the 1920px rendition", () => {
    const big = {
      query: {
        pages: [
          {
            title: "File:Taffer's Tavern.jpg",
            index: 1,
            imageinfo: [
              {
                size: 30_000_000,
                width: 6000,
                height: 4000,
                thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/7/72/T.jpg/640px-T.jpg",
                url: "https://upload.wikimedia.org/wikipedia/commons/7/72/T.jpg",
                mime: "image/jpeg",
              },
            ],
          },
          // Too big and no thumbnail to fall back on: skipped.
          { title: "File:Huge.jpg", index: 2, imageinfo: [{ size: 30_000_000, width: 9000, height: 6000, url: "https://upload.wikimedia.org/h.jpg", mime: "image/jpeg" }] },
        ],
      },
    };
    const list = normalizeWikimedia(big, 1);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      url: "https://upload.wikimedia.org/wikipedia/commons/thumb/7/72/T.jpg/1920px-T.jpg",
      width: 1920,
      height: 1280,
    });
    expect(commonsThumb("https://upload.wikimedia.org/a.jpg", 1920)).toBeNull();
  });
  it("strips HTML and tracking", () => {
    expect(stripHtml("<span>Jane&nbsp;Doe</span> <br/>&#169; 2020 &#x41;")).toBe("Jane Doe © 2020 A");
    expect(stripTracking("https://x.org/a.jpg?utm_source=a&keep=1")).toBe("https://x.org/a.jpg?keep=1");
  });
});

const baseRow: PhotoRow = {
  id: "p1",
  sha256: "abc",
  original_key: "photos/originals/abc.jpg",
  preview_key: null,
  cutout_key: null,
  cutout_box: null,
  cutout_at: null,
  filename: "taffer.jpg",
  content_type: "image/jpeg",
  width: 2000,
  height: 1000,
  bytes: 1234,
  source: "web",
  source_url: "https://upload.wikimedia.org/taffer.jpg",
  source_page: "https://commons.wikimedia.org/wiki/File:Taffer.jpg",
  license: "CC0",
  attribution: "Someone via Wikimedia Commons",
  title: "Jon Taffer",
  notes: "",
  favorite: 1,
  status: "ready",
  error: null,
  description: "A man",
  expression: "shocked",
  tags: '["jon taffer","man"]',
  ai_tags: '["man"]',
  colors: '["#112233"]',
  subjects: '[{"label":"face","x":0.1,"y":0.1,"width":0.2,"height":0.3},{"label":"bad","x":2,"y":0,"width":1,"height":1}]',
  model: "gemma",
  created_at: "2026-12-05T00:00:00.000Z",
  analyzed_at: null,
};

describe("toPhoto", () => {
  it("maps a row without a cutout", () => {
    const p = toPhoto(baseRow);
    expect(p).toMatchObject({
      id: "p1",
      source: "web",
      favorite: true,
      tags: ["jon taffer", "man"],
      colors: ["#112233"],
      subjects: [{ label: "face", x: 0.1, y: 0.1, width: 0.2, height: 0.3 }],
      cutoutUrl: null,
      cutoutBox: null,
      url: "/api/photos/p1/original",
      previewUrl: "/api/photos/p1/preview",
    });
  });
  it("versions the cutout URL and parses the box", () => {
    const p = toPhoto({
      ...baseRow,
      cutout_key: "photos/cutouts/p1.png",
      cutout_box: '{"label":"cutout","x":0.2,"y":0,"width":0.5,"height":1}',
      cutout_at: "2026-12-05T01:02:03.000Z",
    });
    expect(p.cutoutUrl).toBe("/api/photos/p1/cutout?v=2026-12-05T01%3A02%3A03.000Z");
    expect(p.cutoutBox).toEqual({ label: "cutout", x: 0.2, y: 0, width: 0.5, height: 1 });
  });
  it("survives corrupt JSON", () => {
    const p = toPhoto({ ...baseRow, tags: "nope", subjects: "{", source: "other", status: "weird" });
    expect(p.tags).toEqual([]);
    expect(p.subjects).toEqual([]);
    expect(p.source).toBe("upload");
    expect(p.status).toBe("pending");
  });
  it("validates boxes", () => {
    expect(toPhotoBox({ label: "x", x: 0, y: 0, width: 1, height: 1 })).not.toBeNull();
    expect(toPhotoBox({ label: "", x: 0, y: 0, width: 1, height: 1 })).toBeNull();
    expect(toPhotoBox({ label: "x", x: -0.1, y: 0, width: 1, height: 1 })).toBeNull();
  });
});

describe("analyzer routing", () => {
  it("routes thumbnail and photo jobs", () => {
    expect(routeJob({ thumbnailId: "t1" })).toEqual({ kind: "thumbnail", id: "t1" });
    expect(routeJob({ photoId: "p1" })).toEqual({ kind: "photo", id: "p1" });
  });
  it("ignores malformed jobs", () => {
    expect(routeJob(null)).toBeNull();
    expect(routeJob({})).toBeNull();
    expect(routeJob({ photoId: 3 })).toBeNull();
    expect(routeJob("t1")).toBeNull();
  });
});

describe("photo analysis helpers", () => {
  it("normalises model output", () => {
    const a = normalizePhotoAnalysis({
      description: "A man.",
      thumbnailNotes: "Great close-up.",
      expression: "None",
      tags: ["Man", "man", "Close-Up"],
      colors: ["#ABC", "nope"],
    });
    expect(a).toEqual({
      description: "A man.\n\nFor thumbnails: Great close-up.",
      expression: "",
      tags: ["man", "close-up"],
      colors: ["#aabbcc"],
    });
    expect(normalizePhotoAnalysis({ tags: [] })).toBeNull();
  });
  it("keeps manual tags on re-analysis", () => {
    expect(mergePhotoTags(["man", "my pick", "old ai"], ["man", "old ai"], ["man", "suit"])).toEqual(["man", "suit", "my pick"]);
  });
});

describe("photo input validation", () => {
  it("parses patches", () => {
    expect(parsePhotoPatch({ title: " Hi ", favorite: true, tags: ["A"], license: "" })).toEqual({
      title: "Hi",
      favorite: true,
      tags: ["a"],
      license: null,
    });
    expect(() => parsePhotoPatch({ favorite: "yes" })).toThrow();
  });
  it("parses import requests", () => {
    expect(parseImportRequest({ url: " https://x.org/a.jpg ", tags: ["x"], previewUrl: "https://x.org/s.jpg" })).toMatchObject({
      url: "https://x.org/a.jpg",
      tags: ["x"],
      previewUrl: "https://x.org/s.jpg",
    });
    expect(() => parseImportRequest({})).toThrow(/url is required/);
    expect(() => parseImportRequest({ url: "https://x.org", tags: [1] })).toThrow();
  });
  it("validates cutout boxes", () => {
    expect(parseCutoutBox('{"label":"cutout","x":0.1,"y":0,"width":0.8,"height":1}').width).toBe(0.8);
    expect(() => parseCutoutBox("{")).toThrow();
    expect(() => parseCutoutBox({ label: "cutout", x: 0.5, y: 0, width: 0.8, height: 1 })).toThrow(/outside/);
  });
  it("reads PNG headers and image sizes", () => {
    expect(readPngHeader(PNG_1x1)).toEqual({ width: 1, height: 1, colorType: 6 });
    expect(readPngHeader(new Uint8Array(30))).toBeNull();
    expect(readImageSize(PNG_1x1)).toEqual({ width: 1, height: 1 });
    // Minimal JPEG: SOI, APP0 (len 16), SOF0 with 300x200.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0), 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xc8, 0x01, 0x2c, 0x03,
      ...new Array(9).fill(0),
    ]);
    expect(readImageSize(jpeg)).toEqual({ width: 300, height: 200 });
  });
});
