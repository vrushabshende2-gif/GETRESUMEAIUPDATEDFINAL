export const minimumJobDescriptionLines = 20;
export const maximumJobDescriptionCharacters = 20_000;
export const minimumJobDescriptionWords = 150;

export function meaningfulJobDescriptionLines(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|•|\d+[.)])\s*/, "").trim())
    .filter((line) => line.replace(/[^\p{L}\p{N}]/gu, "").length >= 2);
}

export function jobDescriptionLineCount(value: string) {
  return meaningfulJobDescriptionLines(value).length;
}

export function hasMinimumJobDescription(value: string) {
  return jobDescriptionLineCount(value) >= minimumJobDescriptionLines
    || (value.match(/[\p{L}\p{N}]+(?:[+#.-][\p{L}\p{N}]+)*/gu)?.length ?? 0) >= minimumJobDescriptionWords;
}

export function isValidJobDescription(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= maximumJobDescriptionCharacters
    && hasMinimumJobDescription(value);
}

export const jobDescriptionRequirement = `Add at least ${minimumJobDescriptionLines} meaningful lines or ${minimumJobDescriptionWords} words (up to ${maximumJobDescriptionCharacters.toLocaleString("en-IN")} characters).`;
