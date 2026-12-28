export const CURRENT_VERSION = 1;

/** A missing version counts as 0, and a newer one still opens: only a value that is no version at all is refused. */
export function isValidVersion(version: unknown): version is number | undefined {
  return version === undefined || (typeof version === "number" && Number.isSafeInteger(version) && version >= 0);
}
