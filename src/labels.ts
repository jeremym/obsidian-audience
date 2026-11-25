import type { Audience } from "./audience";

/** The wording shown to the user. The values stored in notes stay human / ai / both. */
export const AUDIENCE_LABEL: Record<Audience, string> = {
  human: "For me",
  ai: "For AI",
  both: "Both",
};
