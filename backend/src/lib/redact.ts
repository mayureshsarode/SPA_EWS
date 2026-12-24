/**
 * Removes what identifies a student from a document before it is sent to an outside AI service.
 * The scores are all the service needs.
 */
export function redactPersonal(text: string, person: { name: string; prn: string }): string {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // The full name first, then each part on its own; one- and two-letter parts would hit normal words
  const parts = person.name.split(/\s+/).filter((part) => part.length > 2);
  const names = [person.name.trim().split(/\s+/).map(escape).join("\\s+"), ...parts.map(escape)].filter(Boolean);

  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[removed]")
    .replace(new RegExp(escape(person.prn), "gi"), "[removed]")
    .replace(new RegExp(`(?<![\\p{L}])(${names.join("|")})(?![\\p{L}])`, "giu"), "[removed]")
    .replace(/^(.*\b(?:name|date of birth|dob|address|phone|mobile|contact|roll|prn|candidate id|amcat id)\b[^:\n]*:).*$/gim, "$1 [removed]")
    .replace(/\+?\d[\d -]{8,}\d/g, "[removed]"); // phone and candidate numbers
}
