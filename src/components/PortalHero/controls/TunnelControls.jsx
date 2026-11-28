"use client";

import { useState } from "react";
import { LevaPanel, button, folder, useControls, useCreateStore } from "leva";
import { BOULDER, JOURNEY, TUNNEL_SECTIONS } from "../config";
import { bind, range, serialize } from "./levaBind";

/**
 * A second Leva panel (top-left) just for the void / rock tunnel. Look values
 * (VOID) are live; "Structure" (TUNNEL) rebuilds the rocks / particles.
 * "Copy tunnel config" copies VOID + TUNNEL as JS for config.js.
 */
function createSchema() {
  return {
    "Copy tunnel config": button(() =>
      navigator.clipboard?.writeText(
        // (+ the few loose values from other sections, to set by hand)
        `${serialize(TUNNEL_SECTIONS)}\n\n// JOURNEY.lookAhead: ${JOURNEY.lookAhead} · BOULDER.engrave: ${BOULDER.engrave} · BOULDER.engraveShade: ${BOULDER.engraveShade}`,
      ),
    ),

    "Camera (fall)": folder({
      ...bind("VOID", "sway", { ...range(0, 3, 0.01), label: "sway left/right (m)" }),
      ...bind("VOID", "swayLength", { ...range(10, 200, 1), label: "sway length (m)" }),
      ...bind("VOID", "swayLook", { ...range(0, 1, 0.01), label: "aim follows sway" }),
      ...bind("VOID", "bank", { ...range(0, 30, 0.5), label: "lean into sway (°)" }),
      ...bind("VOID", "parallax", { ...range(0, 1, 0.01), label: "cursor drift" }),
      ...bind("JOURNEY", "lookAhead", { ...range(2, 40, 0.5), label: "look ahead (m)" }),
    }),

    Boulder: folder({
      ...bind("BOULDER", "engrave", { ...range(0, 0.05, 0.001), label: "carving depth (m)" }),
      ...bind("BOULDER", "engraveShade", { ...range(0, 1, 0.01), label: "carving shade" }),
    }),

    Atmosphere: folder({
      ...bind("VOID", "nebula", { ...range(0, 2), label: "nebula" }),
      ...bind("VOID", "nebulaColor"),
      ...bind("VOID", "nebulaGlow"),
      ...bind("VOID", "fog", range(0, 0.08, 0.001)),
      ...bind("VOID", "peek", { ...range(0, 1), label: "peek (before portal)" }),
    }),

    Light: folder({
      ...bind("VOID", "light", { ...range(0, 600), label: "camera light" }),
      ...bind("VOID", "lightDistance", range(2, 80)),
      ...bind("VOID", "lightColor"),
      ...bind("VOID", "fill", { ...range(0, 1.5), label: "violet fill" }),
    }),

    Rocks: folder({
      ...bind("VOID", "crackGlow", { ...range(0, 4), label: "crack glow" }),
      ...bind("VOID", "spin", { ...range(0, 4), label: "rotation × (all)" }),
      ...bind("VOID", "spinX", { ...range(0, 2, 0.01), label: "rotation x (tumble)" }),
      ...bind("VOID", "spinY", { ...range(0, 2, 0.01), label: "rotation y (turn)" }),
      ...bind("VOID", "spinZ", { ...range(0, 2, 0.01), label: "rotation z (roll)" }),
    }),

    "Dust · smoke": folder({
      ...bind("VOID", "dust", { ...range(0, 6), label: "dust" }),
      ...bind("VOID", "dustColor"),
      ...bind("VOID", "dustShutter", { ...range(0, 0.3, 0.005), label: "dust stretch (shutter s)" }),
      ...bind("VOID", "dustMaxStretch", { ...range(0, 12), label: "max stretch (m)" }),
      ...bind("VOID", "smoke", { ...range(0, 2), label: "smoke" }),
      ...bind("VOID", "smokeColor"),
    }),

    "Screen motion": folder({
      ...bind("VOID", "chromatic", { ...range(0, 0.02, 0.0005), label: "edge RGB split" }),
      ...bind("VOID", "speedChromatic", { ...range(0, 0.03, 0.0005), label: "+ split when moving" }),
      ...bind("VOID", "speedBlur", { ...range(0, 0.2, 0.002), label: "motion blur when moving" }),
      ...bind("VOID", "edgeBlur", { ...range(0, 24, 0.5), label: "edge blur (px)" }),
    }),

    Island: folder(
      {
        ...bind("ISLAND_LOOK", "fog", range(0, 0.03, 0.0002)),
        ...bind("ISLAND_LOOK", "fogColor"),
        ...bind("ISLAND_LOOK", "revealFog", { ...range(0, 0.08, 0.001), label: "fog while revealed" }),
        ...bind("ISLAND_LOOK", "sky", range(0, 3)),
        ...bind("ISLAND_LOOK", "skyHorizon"),
        ...bind("ISLAND_LOOK", "skyGlow"),
        ...bind("ISLAND_LOOK", "nebula", range(0, 3)),
        ...bind("ISLAND_LOOK", "stars", range(0, 3)),
        ...bind("ISLAND_LOOK", "moon", { ...range(0, 5), label: "key light" }),
        ...bind("ISLAND_LOOK", "moonColor", { label: "key colour" }),
        ...bind("ISLAND_LOOK", "fill", range(0, 1.5)),
        ...bind("ISLAND_LOOK", "terrain", { label: "ground colour" }),
        ...bind("ISLAND_LOOK", "water", { ...range(0, 3), label: "water reflection" }),
        ...bind("ISLAND_LOOK", "flow", { ...range(0, 3), label: "stream flow" }),
        ...bind("ISLAND_LOOK", "doorLight", { ...range(0, 4), label: "crystal light on ground" }),
        ...bind("ISLAND_LOOK", "portalColor", { label: "glow colour" }),
        ...bind("ISLAND_LOOK", "crystal", { ...range(0, 8), label: "bank crystals" }),
        ...bind("ISLAND_LOOK", "motes", range(0, 4)),
        ...bind("ISLAND_LOOK", "mist", range(0, 2)),
        ...bind("ISLAND_LOOK", "clouds", range(0, 3)),
      },
      { collapsed: true },
    ),

    "Door glass": folder(
      {
        ...bind("DOOR_GLASS", "transmission", range(0, 1, 0.01)),
        ...bind("DOOR_GLASS", "frost", { ...range(0, 1, 0.01), label: "frost (cracks / patches)" }),
        ...bind("DOOR_GLASS", "thickness", { ...range(0, 3, 0.01), label: "thickness (m)" }),
        ...bind("DOOR_GLASS", "ior", { ...range(1, 2.33, 0.01), label: "IOR" }),
        ...bind("DOOR_GLASS", "dispersion", { ...range(0, 10, 0.05), label: "dispersion (rainbow)" }),
        ...bind("DOOR_GLASS", "iceDistortion", { ...range(0, 3, 0.01), label: "ice distortion" }),
        ...bind("DOOR_GLASS", "iceScale", { ...range(0.3, 5, 0.05), label: "ice scale" }),
        ...bind("DOOR_GLASS", "iridescence", range(0, 1, 0.01)),
        ...bind("DOOR_GLASS", "tint"),
        ...bind("DOOR_GLASS", "attenuationColor", { label: "depth colour" }),
        ...bind("DOOR_GLASS", "attenuationDistance", { ...range(0.1, 20, 0.1), label: "depth colour distance" }),
        ...bind("DOOR_GLASS", "specular", range(0, 2, 0.01)),
        ...bind("DOOR_GLASS", "clearcoat", range(0, 1, 0.01)),
        ...bind("DOOR_GLASS", "clearcoatRoughness", { ...range(0, 1, 0.01), label: "clearcoat roughness" }),
        ...bind("DOOR_GLASS", "reflections", range(0, 4, 0.01)),
        ...bind("DOOR_GLASS", "imageBrightness", { ...range(0, 3, 0.01), label: "image brightness" }),
        ...bind("DOOR_GLASS", "imageVignette", { ...range(0, 1, 0.01), label: "image edge fade" }),
        ...bind("DOOR_GLASS", "resolution", { ...range(0.25, 1, 0.05), label: "buffer resolution" }),
        ...bind("DOOR_GLASS", "platformLight", { ...range(0, 5, 0.05), label: "platform step light" }),
        ...bind("DOOR_GLASS", "platformLightColor", { label: "platform light colour" }),
      },
      { collapsed: true },
    ),

    Underwater: folder(
      {
        ...bind("ISLAND_LOOK", "underwaterFog", { ...range(0, 0.2, 0.001), label: "fog" }),
        ...bind("ISLAND_LOOK", "underwaterColor", { label: "water colour" }),
        ...bind("ISLAND_LOOK", "caustics", range(0, 5, 0.01)),
        ...bind("ISLAND_LOOK", "causticColor", { label: "caustics colour" }),
        ...bind("ISLAND_LOOK", "shafts", { ...range(0, 3, 0.01), label: "light shafts" }),
        ...bind("ISLAND_LOOK", "plankton", range(0, 4, 0.01)),
      },
      { collapsed: true },
    ),

    Crystal: folder(
      {
        ...bind("CRYSTAL", "size", range(0.3, 2.5, 0.01)),
        ...bind("CRYSTAL", "spin", { ...range(-0.5, 0.5, 0.005), label: "turn (rad/s)" }),
        ...bind("CRYSTAL", "breath", range(0, 0.2, 0.001)),
        ...bind("CRYSTAL", "bob", { ...range(0, 1.5, 0.01), label: "float (m)" }),
        ...bind("CRYSTAL", "particleSize", { ...range(0.01, 0.2, 0.001), label: "particle size" }),
        ...bind("CRYSTAL", "brightness", range(0, 5)),
        ...bind("CRYSTAL", "colorDeep", { label: "colour deep" }),
        ...bind("CRYSTAL", "colorMid", { label: "colour mid" }),
        ...bind("CRYSTAL", "colorEdge", { label: "colour edges" }),
        ...bind("CRYSTAL", "colorHot", { label: "colour stirred" }),
        ...bind("CRYSTAL", "stirGlow", { ...range(0, 4), label: "stirred glow" }),
        ...bind("CRYSTAL", "spring", { ...range(0, 10, 0.05), label: "reform pull" }),
        ...bind("CRYSTAL", "damping", { ...range(0, 6, 0.05), label: "damping (fluidity)" }),
        ...bind("CRYSTAL", "flow", { ...range(0, 3), label: "idle drift" }),
        ...bind("CRYSTAL", "cursorRadius", { ...range(0.2, 5, 0.05), label: "cursor reach (m)" }),
        ...bind("CRYSTAL", "push", { ...range(0, 120, 0.5), label: "cursor push" }),
        ...bind("CRYSTAL", "swirl", { ...range(0, 120, 0.5), label: "cursor swirl" }),
        ...bind("CRYSTAL", "drag", { ...range(0, 10, 0.05), label: "cursor drag" }),
        ...bind("CRYSTAL", "halo", range(0, 3)),
        ...bind("CRYSTAL", "light", { ...range(0, 5), label: "light on water" }),
      },
      { collapsed: true },
    ),

    Planet: folder(
      {
        ...bind("ISLAND_LOOK", "planet", { ...range(0, 4), label: "brightness" }),
        ...bind("PLANET", "size", { ...range(0.03, 0.5, 0.005), label: "size (rad)" }),
        ...bind("PLANET", "azimuth", { ...range(-90, 90, 0.5), label: "position ↔ (°)" }),
        ...bind("PLANET", "elevation", { ...range(-10, 70, 0.5), label: "position ↕ (°)" }),
        ...bind("PLANET", "phase", { ...range(0, 1, 0.01), label: "phase (full → crescent)" }),
        ...bind("PLANET", "lightRoll", { ...range(0, 360, 1), label: "light side (°)" }),
        ...bind("PLANET", "colorA", { label: "bands dark" }),
        ...bind("PLANET", "colorB", { label: "bands light" }),
        ...bind("PLANET", "colorC", { label: "storms" }),
        ...bind("PLANET", "bands", range(0.2, 4, 0.05)),
        ...bind("PLANET", "turbulence", range(0, 2, 0.01)),
        ...bind("PLANET", "spin", { ...range(0, 0.02, 0.0005), label: "cloud drift" }),
        ...bind("PLANET", "atmosphereColor", { label: "atmosphere colour" }),
        ...bind("PLANET", "atmosphere", range(0, 4)),
        ...bind("PLANET", "halo", range(0, 4)),
        ...bind("PLANET", "rings", { ...range(0, 1.5, 0.01), label: "rings" }),
        ...bind("PLANET", "ringTilt", { ...range(-60, 60, 0.5), label: "rings tilt (°)" }),
        ...bind("PLANET", "ringRoll", { ...range(-90, 90, 0.5), label: "rings slant (°)" }),
        ...bind("PLANET", "ringInner", { ...range(1, 3, 0.01), label: "rings inner" }),
        ...bind("PLANET", "ringOuter", { ...range(1.1, 4, 0.01), label: "rings outer" }),
        ...bind("PLANET", "ringColor", { label: "rings colour" }),
      },
      { collapsed: true },
    ),

    "Structure (rebuilds)": folder(
      {
        ...bind("TUNNEL", "rockDensity", { ...range(0.2, 3), label: "rock amount" }),
        ...bind("TUNNEL", "dust", { ...range(0, 8000, 100), label: "dust count" }),
        ...bind("TUNNEL", "smokeCount", range(0, 60, 1)),
        ...bind("TUNNEL", "ahead", { ...range(10, 130, 1), label: "rocks drawn ahead (m)" }),
      },
      { collapsed: true },
    ),
  };
}

export default function TunnelControls() {
  const store = useCreateStore();
  const [schema] = useState(createSchema);
  useControls(schema, { store });
  return (
    // (scrollable: the panel is taller than the screen with its folders open)
    <div style={{ position: "fixed", top: 12, left: 12, width: 320, zIndex: 1000, maxHeight: "calc(100vh - 24px)", overflowY: "auto", overscrollBehavior: "contain" }} data-lenis-prevent>
      <LevaPanel store={store} fill collapsed={false} titleBar={{ title: "Tunnel" }} />
    </div>
  );
}
