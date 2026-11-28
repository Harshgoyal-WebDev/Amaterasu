import localFont from "next/font/local";
import { DM_Sans } from "next/font/google";

// PP Neue Montreal: headings and UI (needs a web licence before launch; .otf as shipped by studio-site)
export const montreal = localFont({
  src: [
    { path: "../../../public/bispo/fonts/ppneuemontreal-book.otf", weight: "400", style: "normal" },
    { path: "../../../public/bispo/fonts/ppneuemontreal-medium.otf", weight: "500", style: "normal" },
  ],
  variable: "--bispo-montreal",
  display: "swap",
});

// DM Sans: paragraphs and small running text
export const dmSans = DM_Sans({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--bispo-dm-sans",
  display: "swap",
});
