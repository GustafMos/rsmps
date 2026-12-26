import type { Try, TrySpec } from '../types';
import type { GraphDoc } from '../../../engine/types';
import { brokenBroadcastGraph } from '../../templates-looks';
import { chromeWordsGraph, endlessRoomsGraph, fallThroughGraph, flowerNetGraph, freeFallGraph, livePortfolioGraph, pictureRiverGraph, popupBookGraph, roadTripGraph, tvWallGraph, twoFacesGraph } from '../../templates-web';

/** A template's nodes and wires for a try, with its Output off. Read when the try is, not when this file loads. */
const from = (g: GraphDoc): { nodes: TrySpec[]; wires: string[] } => {
  const left = Math.min(...g.nodes.map((n) => n.x));
  const top = Math.min(...g.nodes.map((n) => n.y));
  return {
    // a try draws its nodes taller than the template lays them: spread the rows
    nodes: g.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      at: [n.x - left, (n.y - top) * 1.6],
      ...(n.label ? { label: n.label } : {}),
      params: n.type === 'image-out' ? { ...n.params, enabled: false } : n.params,
    })),
    wires: g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`),
  };
};

export const TRIES: Try[] = [
  {
    id: 'b90-57-trackpad',
    version: '0.90.0-beta.57',
    title: 'Move the graph with a trackpad',
    steps: ["On a laptop, slide two fingers over the node graph.", "Pinch two fingers apart and together."],
    expect: "Sliding moves the graph, pinching zooms it. A mouse wheel still zooms.",
    where: 'computer',
    nodes: [{ id: 'noise', type: 'noise', label: 'Noise' }],
    wires: [],
    focus: 'noise',
  },
  {
    id: 'b90-57-website',
    version: '0.90.0-beta.57',
    title: "A website from the start screen",
    steps: ["Go to the start screen and click A website.", "Pick Road trip.", "Press play."],
    expect: "A finished web page with made-up projects: a car drives past billboards.",
    nodes: [],
    wires: [],
  },
  {
    id: 'b90-57-road',
    version: '0.90.0-beta.57',
    title: "Road trip: your own projects",
    steps: ["Press play.", "Select Your projects, open the first project and change its title.", "Add a picture to it and tap the person or thing in it.", "Select Page and press Export website."],
    expect: "The sign and the billboard change. The exported page, opened from a web host, scrolls and drives.",
    get nodes() {
      return from(roadTripGraph()).nodes;
    },
    get wires() {
      return from(roadTripGraph()).wires;
    },
    focus: 'out',
    project: { duration: 30, loop: true },
  },
  {
    id: 'b90-57-parts',
    version: '0.90.0-beta.57',
    title: "Small parts for big nodes",
    steps: ["Select The road.", "In the Inspector, under Parts, press + Car.", "Change the car's colour."],
    expect: "A Road Car node appears, wired in, and the car changes colour.",
    get nodes() {
      return from(roadTripGraph()).nodes;
    },
    get wires() {
      return from(roadTripGraph()).wires;
    },
    focus: 'out',
    project: { duration: 30, loop: true },
  },
  {
    id: 'b90-57-flower',
    version: '0.90.0-beta.57',
    title: "Flower net",
    steps: ["Select Page and press Export website.", "Open it from a web host: drag the net and click a bud."],
    expect: "A net of flowers you can drag; a bud opens its project.",
    get nodes() {
      return from(flowerNetGraph()).nodes;
    },
    get wires() {
      return from(flowerNetGraph()).wires;
    },
    focus: 'out',
    project: { duration: 30, loop: true },
  },
  {
    id: 'b90-57-book',
    version: '0.90.0-beta.57',
    title: "Pop-up book",
    steps: ["Press play.", "Select Your projects and change a word in Spreads."],
    expect: "Pages turn and shapes stand up from them. Your word appears.",
    get nodes() {
      return from(popupBookGraph()).nodes;
    },
    get wires() {
      return from(popupBookGraph()).wires;
    },
    focus: 'out',
    project: { duration: 30, loop: true },
  },
  {
    id: 'b90-57-river',
    version: '0.90.0-beta.57',
    title: "Picture river",
    steps: ["Press play.", "Select Your projects and add a picture to the first one."],
    expect: "Pictures flow past, and yours is among them.",
    get nodes() {
      return from(pictureRiverGraph()).nodes;
    },
    get wires() {
      return from(pictureRiverGraph()).wires;
    },
    focus: 'out',
    project: { duration: 18, loop: true },
  },
  {
    id: 'b90-57-rooms',
    version: '0.90.0-beta.57',
    title: "Endless rooms",
    steps: ["Press play."],
    expect: "You fly from screen to screen through decorated rooms, for ever.",
    get nodes() {
      return from(endlessRoomsGraph()).nodes;
    },
    get wires() {
      return from(endlessRoomsGraph()).wires;
    },
    focus: 'out',
    project: { duration: 30, loop: true },
  },
  {
    id: 'b90-57-words',
    version: '0.90.0-beta.57',
    title: "Chrome words",
    steps: ["Press play.", "Select Your words and type your own, one word per line."],
    expect: "Puffy chrome letters that melt from one word into the next.",
    get nodes() {
      return from(chromeWordsGraph()).nodes;
    },
    get wires() {
      return from(chromeWordsGraph()).wires;
    },
    focus: 'out',
    project: { duration: 9, loop: true },
  },
  {
    id: 'b90-57-faces',
    version: '0.90.0-beta.57',
    title: "Two faces",
    steps: ["Press play."],
    expect: "A cloud of discs turns from one made-up picture into the next.",
    get nodes() {
      return from(twoFacesGraph()).nodes;
    },
    get wires() {
      return from(twoFacesGraph()).wires;
    },
    focus: 'out',
    project: { duration: 12, loop: true },
  },
  {
    id: 'b90-57-tvwall',
    version: '0.90.0-beta.57',
    title: "TV wall",
    steps: ["Press play.", "Select Page, press Export website, open it from a web host and click a television."],
    expect: "A pile of old televisions; a click flies into one.",
    get nodes() {
      return from(tvWallGraph()).nodes;
    },
    get wires() {
      return from(tvWallGraph()).wires;
    },
    focus: 'out',
    project: { duration: 30, loop: true },
  },
  {
    id: 'b90-57-freefall',
    version: '0.90.0-beta.57',
    title: "Free fall",
    steps: ["Press play."],
    expect: "You fall past your projects through clouds.",
    get nodes() {
      return from(freeFallGraph()).nodes;
    },
    get wires() {
      return from(freeFallGraph()).wires;
    },
    focus: 'out',
    project: { duration: 30, loop: true },
  },
  {
    id: 'b90-57-fall',
    version: '0.90.0-beta.57',
    title: "Depth maps for a whole list",
    steps: ["Press play.", "Select Your pictures and add three pictures.", "Press Make depth maps (or Update depth maps) in the Inspector."],
    expect: "A second list of depth maps is made and wired in, and you fly through your pictures.",
    get nodes() {
      return from(fallThroughGraph()).nodes;
    },
    get wires() {
      return from(fallThroughGraph()).wires;
    },
    project: { duration: 12, loop: true },
  },
  {
    id: 'b90-57-subject',
    version: '0.90.0-beta.57',
    title: "Portfolio: tap the subject",
    steps: ["Select Tap the subject.", "Tap another place in a picture, then press play."],
    expect: "The flight goes through the point you tapped.",
    get nodes() {
      return from(livePortfolioGraph()).nodes;
    },
    get wires() {
      return from(livePortfolioGraph()).wires;
    },
    project: { duration: 12, loop: true },
  },
  {
    id: 'b90-57-column',
    version: '0.90.0-beta.57',
    title: "Picture Column and Look Slider",
    steps: ["View Picture Column and drag Position.", "View Look Slider and drag Index from 0 to 1."],
    expect: "The column of pictures moves up and down. The second picture slides in over the first.",
    nodes: [
      { id: 'col', type: 'picture-column', label: 'Picture Column' },
      { id: 'a', type: 'gradient', label: 'First look' },
      { id: 'b', type: 'noise', label: 'Second look' },
      { id: 'slide', type: 'look-slider', label: 'Look Slider' },
    ],
    wires: ['a>slide.images', 'b>slide.images'],
    focus: 'col',
  },
  {
    id: 'b90-57-save-media',
    version: '0.90.0-beta.57',
    title: "Save with media",
    steps: ["Open File (phone: More) and choose Save with media….", "Open the saved .zip."],
    expect: "The project opens again with its pictures.",
    nodes: [],
    wires: [],
  },
  {
    id: 'b90-57-assistant',
    version: '0.90.0-beta.57',
    title: "An assistant builds a website",
    steps: ["Open Settings, AI assistant, and choose a folder with a few pictures.", "Ask your assistant: make a road trip website with my pictures and show it on a phone."],
    expect: "It uses your pictures, saves in that folder and shows a picture of the page.",
    where: 'desktop-app',
    nodes: [],
    wires: [],
  },
  {
    id: 'b90-57-fire',
    version: '0.90.0-beta.57',
    title: "Smoke and fire from depth",
    steps: ["Press play.", "Move Fire to 1, then to 0.", "Move Turn to 50."],
    expect: "A smoking head over a floor. At 1 it is all alight, at 0 only smoke, and it turns as one 3D thing.",
    nodes: [{ id: 'fire', type: 'depth-fire-smoke', label: 'Depth Fire & Smoke' }],
    wires: [],
    focus: 'fire',
  },
  {
    id: 'b90-57-fire-camera',
    version: '0.90.0-beta.57',
    title: "Set yourself on fire",
    steps: ["Switch on Your camera with the button on its header and allow it.", "Press play."],
    expect: "You, with heavy smoke sliding off and flames at your outline.",
    nodes: [
      { id: 'cam', type: 'camera-in', label: 'Your camera', off: true },
      { id: 'depth', type: 'depth-live', label: 'Live Depth' },
      { id: 'fire', type: 'depth-fire-smoke', label: 'Depth Fire & Smoke', params: { fire: 0.55 } },
    ],
    wires: ['cam>depth.image', 'cam>fire.image', 'depth.depth>fire.depth'],
    focus: 'fire',
  },
  {
    id: 'b90-57-steady',
    version: '0.90.0-beta.57',
    title: "Depth Stabilizer",
    steps: ["Press play.", "Drag Steady between 0 and 0.9.", "Set Near is to Black, then back to White."],
    expect: "The depth picture stays calm, and Black swaps near and far.",
    nodes: [
      { id: 'thing', type: 'shape', label: 'Near thing', params: { kind: 'ellipse', y: 0.55, width: 0.55, height: 0.5, fill: [0.85, 0.85, 0.85, 1] } },
      { id: 'steady', type: 'depth-stabilizer', label: 'Depth Stabilizer' },
    ],
    wires: ['thing>steady.depth'],
    focus: 'steady',
  },
  {
    id: 'b90-57-carrier',
    version: '0.90.0-beta.57',
    title: "Carrier Loss",
    steps: ["Press play.", "On Carrier Loss, raise Vertical Smear to 15.", "Turn Blue Bleed to 0, then to 2.", "Set Torn Lines to 1."],
    expect: "Light areas stay clean, half tones break into streaks, blue leaks over the dark and thin torn lines jump around.",
    get nodes() {
      return from(brokenBroadcastGraph()).nodes;
    },
    get wires() {
      return from(brokenBroadcastGraph()).wires;
    },
    focus: 'loss',
    project: { duration: 4, loop: true },
  },
  {
    id: 'b90-57-orbit',
    version: '0.90.0-beta.57',
    title: "Turn a hypercube by dragging",
    steps: ["Drag on the picture with the middle mouse button (phone: press Orbit view, then drag with one finger).", "Turn the wheel (phone: pinch).", "Press Keep this view."],
    expect: "The cube turns under your drag and comes closer. A 3D Camera node appears and the picture does not change.",
    nodes: [{ id: 'cube', type: 'hypercube', label: 'Hypercube' }],
    wires: [],
    focus: 'cube',
  },
  {
    id: 'b90-57-look',
    version: '0.90.0-beta.57',
    title: "Look around in Fake 360",
    steps: ["Drag on the picture with the middle mouse button (phone: Orbit view).", "Turn the wheel."],
    expect: "You look around inside a brick room, and the wall follows your pointer.",
    nodes: [
      { id: 'bricks', type: 'pattern', label: 'Bricks', params: { kind: 'bricks' } },
      { id: 'room', type: 'fake-360', label: 'Fake 360', params: { output: 'look' } },
    ],
    wires: ['bricks>room.front'],
    focus: 'room',
  },
  {
    id: 'b90-57-rain',
    version: '0.90.0-beta.57',
    title: "Walk around the rain",
    steps: ["Press play.", "Drag on the picture a little to the side (middle mouse button; phone: Orbit view).", "Press Scene camera to go back.", "Open Advanced settings and set Splash detail to 0, then 1."],
    expect: "Near things stand out from the background with rain between them. The rain is thin streaks and fine spray; at 0 the splashes are beads.",
    nodes: [
      { id: 'floor', type: 'gradient', label: 'Floor', params: { angle: 90, colors: [[0, 0, 0, 1], [0.45, 0.45, 0.45, 1]] } },
      { id: 'thing', type: 'shape', label: 'Near thing', params: { kind: 'ellipse', y: 0.55, width: 0.55, height: 0.3, fill: [0.85, 0.85, 0.85, 1] } },
      { id: 'both', type: 'merge', label: 'Scene and depth' },
      { id: 'rain', type: 'rain-on-depth', label: 'Rain', params: { size: 1.4, streak: 1.6, opacity: 0.6, lit: 0.7, splashDetail: 1 } },
    ],
    wires: ['floor>both.background', 'thing>both.foreground', 'both>rain.image', 'both>rain.depth'],
    focus: 'rain',
  },
  {
    id: 'b90-57-xy',
    version: '0.90.0-beta.57',
    title: "X and Y fields on a phone",
    steps: ["Open Graph and look at the Scene on top node."],
    expect: "Opacity, X / Y and Scale each have their own row.",
    where: 'phone',
    nodes: [
      { id: 'a', type: 'gradient', label: 'Picture' },
      { id: 'b', type: 'noise', label: 'Noise' },
      { id: 'm', type: 'merge', label: 'Scene on top' },
    ],
    wires: ['a>m.background', 'b>m.foreground'],
    focus: 'm',
  },
  {
    id: 'b90-57-golive',
    version: '0.90.0-beta.57',
    title: "Go live stays sharp",
    steps: ["Set Preview quality to 25%.", "Press Go live."],
    expect: "The preview gets sharp while live and goes back after.",
    where: 'desktop-app',
    nodes: [{ id: 'n', type: 'noise', label: 'Noise' }],
    wires: [],
    focus: 'n',
  },
  {
    id: 'b90-57-colmap',
    version: '0.90.0-beta.57',
    title: "COLMAP on a Mac",
    steps: ["On a Mac, open Plugins, Official add-ons, and press Install on COLMAP."],
    expect: "It installs without the message about the expected program.",
    where: 'desktop-app',
    nodes: [],
    wires: [],
  },
];
