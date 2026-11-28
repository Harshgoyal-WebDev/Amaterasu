import MaskRevealHero from "@/components/MaskRevealHero/MaskRevealHero";

export const metadata = {
  title: "Two Faces — Mask Reveal",
  description: "Cursor-driven liquid mask reveal between two portraits.",
};

export default function MaskRevealPage() {
  return (
    <main className="bg-black">
      <MaskRevealHero />
    </main>
  );
}
