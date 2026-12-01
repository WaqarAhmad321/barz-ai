import { site } from "@/content/home";
import { SOCIAL_CARD_SIZE, socialCard } from "./og/social-card";

export const alt = site.ogAlt;
export const size = SOCIAL_CARD_SIZE;
export const contentType = "image/png";

export default function OpenGraphImage() {
  return socialCard();
}
