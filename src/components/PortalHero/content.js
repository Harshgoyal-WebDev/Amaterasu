/**
 * Portfolio content shown on the Temporal Island (chapter 02).
 *
 * One temporal door per project, alternating banks along the stream in this
 * order (clicking a door opens it in close-up, with its `details`).
 * `preview` is the experience trapped inside the frosted glass: a
 * portrait capture (≈ 3:5) of the project. Leave it null for a project with
 * no capture yet — its door shows a sealed, glowing interior instead.
 */
export const PROJECTS = [
  {
    key: "infinity-castle",
    name: "Infinity Castle",
    description: "An endless, scroll-driven journey through an impossible Japanese castle.",
    tags: ["React Three Fiber", "Three.js", "Web Audio", "Blender"],
    details: [
      "A castle assembled at runtime from Blender prefab chunks — every visible way on exists",
      "Junctions commit the way you pick; back up and the choice is open again",
      "Falls under gravity, landings that thud, crows that steer round anything solid",
      "Generative Web Audio: room tone, wind, creaks, shoji slides, footsteps",
    ],
    href: "/infinity-castle",
    preview: "/assets/projects/infinity-castle.webp",
  },
  {
    key: "mcanzee",
    name: "MCanzee",
    description: "Creative digital studio crafting digital experiences that move brands forward.",
    tags: ["React Three Fiber", "GSAP", "GLSL", "Web Audio"],
    details: [
      "A scroll-driven 3D hero on a GSAP timeline",
      "Custom water, mist and sky shaders, glowing runes and a lens",
      "A generative ambient soundtrack synthesised with Web Audio",
    ],
    href: "/mcanzee",
    preview: "/assets/projects/mcanzee.webp",
  },
  {
    key: "amaterasu",
    name: "Amaterasu",
    description: "A scroll-driven WebGL story: a particle brain, a parallax portrait and a tunnel of particle faces.",
    tags: ["Next.js", "React Three Fiber", "GSAP", "Lenis"],
    details: [
      "A particle brain blob that opens the story",
      "A parallax portrait lit from depth and normal maps",
      "A tunnel of particle faces and an image that breaks into particles",
    ],
    href: "/",
    preview: "/assets/projects/amaterasu.webp",
  },
  // Placeholders — replace with your next projects (name, description, tags,
  // href, and a ≈3:5 portrait capture in /public/assets/projects/).
  {
    key: "project-04",
    name: "Project 04",
    description: "Coming soon.",
    tags: [],
    details: [],
    href: "",
    preview: null,
  },
  {
    key: "project-05",
    name: "Project 05",
    description: "Coming soon.",
    tags: [],
    details: [],
    href: "",
    preview: null,
  },
];

/**
 * The contact portal at the end of the journey. `href` is where the arrow
 * leads (e.g. "mailto:you@example.com" or a booking link) — empty until set.
 */
export const CONTACT = {
  eyebrow: "Contact",
  title: "Let's Build Something Together.",
  subtitle: "Let's create something extraordinary.",
  href: "",
  cta: "Start a conversation",
};
