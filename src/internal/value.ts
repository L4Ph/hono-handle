type EscapedString = {
  isEscaped: true;
  toString(): string;
};

export const isEscapedString = (value: unknown): value is EscapedString =>
  typeof value === "object" &&
  value !== null &&
  (value as { isEscaped?: boolean }).isEscaped === true &&
  typeof (value as { toString?: unknown }).toString === "function";

/**
 * Convert a value that reaches a text or attribute position to a string.
 * Escaped Hono values keep their raw HTML; plain objects fall back to JSON.
 */
export const valueToString = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (typeof value === "symbol") {
    return value.toString();
  }
  if (value == null) {
    return "";
  }
  if (isEscapedString(value)) {
    return value.toString();
  }
  if (typeof value === "function") {
    return value.toString();
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value) ?? "";
    } catch {
      return "";
    }
  }
  return "";
};
