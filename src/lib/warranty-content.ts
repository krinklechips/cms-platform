export type WarrantyCoverageRow = {
  treatment: string;
  coverage: string;
  period: string;
};

export type WarrantyTerms = {
  intro: string | null;
  coverageRows: WarrantyCoverageRow[];
  covered: string[];
  notCovered: string[];
  validityConditions: string[];
  validityNote: string | null;
  postWarrantyIntro: string | null;
  postWarrantyBenefit: string | null;
  postWarrantyTerms: string[];
  limitationOfLiability: string | null;
  nonTransferability: string | null;
  clinicalAssessment: string | null;
  contactEmail: string | null;
  contactWebsite: string | null;
  contactPhone: string | null;
  discrepancyNote: string | null;
};

export const WARRANTY_TEXT_DEFAULTS: Record<string, string> = {
  metadataTitle: "Dental Services Warranty Terms | Roomchang Dental Hospital",
  metadataDescription: "Roomchang Dental Hospital's Dental Services Warranty Program: coverage periods for implants, crowns, veneers and composite restorations, what is and isn't covered, validity conditions, and the post-warranty benefit.",
  backToPricing: "Back to Pricing",
  program: "Dental Services Warranty Program",
  title: "Warranty Terms",
  unavailableBeforeLink: "Our warranty terms are being updated. Please",
  unavailableLink: "contact us",
  unavailableAfterLink: "and our team will be glad to walk you through your warranty coverage.",
  coverageHeading: "Warranty Coverage Period",
  treatment: "Treatment",
  coverage: "Coverage",
  period: "Warranty Period",
  covered: "What Is Covered",
  notCovered: "What Is Not Covered",
  validityHeading: "Conditions for Warranty Validity",
  validityIntro: "To maintain warranty coverage, patients must:",
  postWarrantyHeading: "Post-Warranty Benefit",
  postWarrantyTerms: "Terms and Conditions for Post-Warranty Benefit",
  limitationOfLiability: "Limitation of Liability",
  nonTransferability: "Non-Transferability",
  clinicalAssessment: "Clinical Assessment",
  contactHeading: "Questions about your warranty?",
  contactDescription: "Our team is happy to explain your coverage and help with any warranty claim.",
  contactLink: "Contact Us",
};

export const WARRANTY_LIMITS = { entries: 100, paragraph: 20000, item: 2000, contact: 2048 } as const;

const paragraphKeys = [
  "intro", "validityNote", "postWarrantyIntro", "postWarrantyBenefit", "limitationOfLiability",
  "nonTransferability", "clinicalAssessment", "discrepancyNote",
] as const;
const listKeys = ["covered", "notCovered", "validityConditions", "postWarrantyTerms"] as const;
const contactKeys = ["contactEmail", "contactWebsite", "contactPhone"] as const;
const coverageKeys = ["treatment", "coverage", "period"] as const;
const termsKeys = [...paragraphKeys, ...listKeys, ...contactKeys, "coverageRows"];

function exactRecord(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => {
      const property = Object.getOwnPropertyDescriptor(value, key);
      return property?.enumerable && Object.hasOwn(property, "value");
    });
}

function isListOf<T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
      value.length > WARRANTY_LIMITS.entries || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let index = 0; index < value.length; index++) {
    const item = Object.getOwnPropertyDescriptor(value, index);
    if (!item?.enumerable || !Object.hasOwn(item, "value") || !isItem(item.value)) return false;
  }
  return true;
}

const isString = (value: unknown): value is string => typeof value === "string";
const isNullableString = (value: unknown) => value === null || isString(value);
const isCoverageRow = (row: unknown): row is WarrantyCoverageRow =>
  exactRecord(row, coverageKeys) && coverageKeys.every(key => isString(row[key]));

// The editor can display structurally intact input while an editor completes a contact value.
export function hasWarrantyTermsShape(value: unknown): value is WarrantyTerms {
  return exactRecord(value, termsKeys) &&
    [...paragraphKeys, ...contactKeys].every(key => isNullableString(value[key])) &&
    listKeys.every(key => isListOf(value[key], isString)) &&
    isListOf(value.coverageRows, isCoverageRow);
}

function isWarrantyWebsite(value: string): boolean {
  // Earlier legacy terms could contain a bare hostname such as www.roomchang.com.
  if (/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value)) return true;
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.username && !url.password);
  } catch {
    return false;
  }
}

export function validateWarrantyTerms(value: unknown): true | string {
  if (value === null) return true;
  if (!hasWarrantyTermsShape(value)) return "Enter warranty paragraphs, coverage rows, lists and contact details in the expected format.";
  if (paragraphKeys.some(key => (value[key]?.length ?? 0) > WARRANTY_LIMITS.paragraph)) {
    return `Each warranty paragraph must be ${WARRANTY_LIMITS.paragraph} characters or fewer.`;
  }
  if (listKeys.some(key => value[key].some(item => item.length > WARRANTY_LIMITS.item)) ||
      value.coverageRows.some(row => coverageKeys.some(key => row[key].length > WARRANTY_LIMITS.item))) {
    return `Each warranty list entry or coverage field must be ${WARRANTY_LIMITS.item} characters or fewer.`;
  }
  const { contactEmail, contactWebsite, contactPhone } = value;
  if (contactEmail && (contactEmail.length > 254 || !/^[a-z0-9.!$'*+\/=_`{|}~^-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(contactEmail))) {
    return "Enter a single warranty contact email address.";
  }
  if (contactWebsite && (contactWebsite.length > WARRANTY_LIMITS.contact || !isWarrantyWebsite(contactWebsite))) {
    return "Enter an HTTP or HTTPS warranty website address or a hostname.";
  }
  if (contactPhone && (contactPhone.length > 80 || !/^\+?[\d(). -]+$/.test(contactPhone) || !/\d/.test(contactPhone))) {
    return "Enter a warranty contact phone number.";
  }
  return true;
}
