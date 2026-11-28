import BispoPage from "@/components/Bispo/BispoPage";
import projects from "@/components/Bispo/projects.json";

export const metadata = {
  title: "s.map — Work",
  description: "We build brands with purpose, design, and identity.",
};

export default function Page() {
  return <BispoPage data={projects} />;
}
