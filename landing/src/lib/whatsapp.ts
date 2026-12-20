import { whatsapp } from "@/content/home";
import { createWhatsappLink } from "./whatsapp-link";

export const whatsappLink = createWhatsappLink(
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER,
  whatsapp.greeting,
);
