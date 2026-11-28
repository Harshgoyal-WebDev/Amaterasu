import BispoPage from "@/components/Bispo/BispoPage";
import projects from "@/components/Bispo/projects.json";

// Same page with the original's /v2 spacing variant: taller row gaps, wider gutters, tags only on hover
export const metadata = {
  title: "s.map — Work",
  description: "We build brands with purpose, design, and identity.",
};

export default function Page() {
  return <BispoPage data={projects} variant="v2" />;
}
