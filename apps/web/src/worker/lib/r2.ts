const IMMUTABLE = "private, max-age=31536000, immutable";

/** Streams an R2 object with content-type, ETag and conditional GET support. */
export async function serveR2(
  bucket: R2Bucket,
  key: string,
  request: Request,
  fallbackType = "application/octet-stream",
  cacheControl = IMMUTABLE,
): Promise<Response | null> {
  const ifNoneMatch = request.headers.get("if-none-match");
  const obj = await bucket.get(key, ifNoneMatch ? { onlyIf: { etagDoesNotMatch: stripEtag(ifNoneMatch) } } : undefined);
  if (!obj) return null;
  const headers = new Headers();
  headers.set("content-type", obj.httpMetadata?.contentType ?? fallbackType);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", cacheControl);
  headers.set("x-content-type-options", "nosniff");
  if (!("body" in obj)) return new Response(null, { status: 304, headers });
  headers.set("content-length", String(obj.size));
  return new Response(obj.body, { headers });
}

function stripEtag(value: string): string {
  return value.replace(/^W\//, "").replace(/"/g, "").trim();
}
