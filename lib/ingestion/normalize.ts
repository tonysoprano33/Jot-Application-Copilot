export function canonicalizeJobUrl(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    [
      "trk",
      "trackingId",
      "refId",
      "originalSubdomain",
      "position",
      "pageNum",
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "ref",
    ].forEach((param) => url.searchParams.delete(param));
    return url.toString();
  } catch {
    return value;
  }
}

export function normalizeTextFingerprint(value: string) {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}
