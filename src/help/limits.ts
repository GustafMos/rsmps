/**
 * Known limitations per node, in plain words, shown on the node's handbook page (Help panel, handbook site, MCP) and in the GitHub wiki.
 * Only write what is known to be true today, and delete a line in the change that lifts it. Keys are node ids; one short sentence each.
 * Do not repeat what `requires` on the node already says (desktop app only, needs a local server): the handbook adds that by itself.
 */
const LIVE = 'Live preview only: an export has no live picture. Record it first, then use the clip in a Media In.';
const NO_CLI_MODEL = 'The command line cannot run the AI model. It uses a result you already made in the app.';
const CLOTH = [
  'No self-collision: the cloth can pass through itself.',
  'Things that move very fast can pass through the cloth.',
];
const GAS = [
  'Normal and High quality need a real graphics card to play in real time. Use Cache simulation for heavy scenes.',
  'The smoke fades out near the sides and top of its invisible box, so strong wind pushes it into that fade.',
];

export const NODE_LIMITS: Readonly<Record<string, readonly string[]>> = {
  // live inputs
  'camera-in': [LIVE, 'A recording made from it has the picture only, no sound.'],
  'url-in': [LIVE],
  'phone-camera': [LIVE],
  'crowd-cameras': [LIVE, 'Needs a small free relay that you put online once on your own Cloudflare account.'],
  'screen-in': [LIVE, 'Works on computers only: phones and tablets do not let an app capture the screen.', 'Computer sound: Firefox shares none, and the desktop app can share it on Windows only.'],
  'webpage-in': ['Works only in the desktop app: a web page is not allowed to draw another site.', 'Live preview only: it cannot be exported or recorded.', 'At most 8 web pages at once.'],
  'screen-touch': ['Touches are live only: an export has none.'],
  microphone: ['Live only. To export the sound, record it first, for example on an Audio Timeline.'],

  // AI models and finders
  'body-pose': ['Points that are hidden or out of the picture are guesses, such as the far arm when someone stands sideways.', 'It does not measure how far away the person is.', 'The command line cannot run it: it finds nobody there.'],
  'hand-track': ['Hands that cross or hide each other are guesses.', 'Fingers are followed in the picture only, not how far away they are.', 'The command line cannot run it: it finds no hands there.'],
  'face-capture': ['The turn of the head is measured, but not where the head is in the room.', 'The command line cannot run it: it finds no faces there.'],
  'animal-pose': ['2D only: positions in the picture, with no depth.', 'Works best from the side. Fur hides joints, so elbows and knees are guesses.', 'Animals that are small, curled up or mostly hidden may be missed.', 'The command line cannot run it: it finds no animals there.'],
  'depth-ai': ['Needs a 50 MB model that you download once in the app.', NO_CLI_MODEL],
  'style-transfer-ai': ['Needs a 27 MB model that you download once in the app.', 'It is rendered ahead of time, so its Progress cannot follow a number wire.', NO_CLI_MODEL],
  'ai-mask': ['Needs a 21 MB model that you download once in the app.'],
  'depth-estimate': ['A quick guess from the picture, not an AI model. Use AI Depth for real depth.'],

  // tracking and 3D from video
  'splat-train': ['Needs the COLMAP and Brush add-ons (130 to 415 MB downloads) and a graphics card that Brush can use.', 'Needs a still, textured subject and a camera that really moves around it. Tested on made-up scenes only, so real phone footage can be harder.', 'The command line cannot run it.'],
  'track-camera': ['Needs the COLMAP add-on, which you install in Plugins.'],
  'splat-3d': ['Compressed .spz files are not supported.'],

  // characters
  'character-3d': ['A file needs a human skeleton (hips, arms and legs) to copy a body pose.', 'Draco or meshopt compressed files, and files with separate .bin or picture files, are not supported. Export as one .glb.', 'Only rotations are copied from a body pose: the character stays in place.'],

  // cloth
  flag: [...CLOTH, 'The flag is held along its whole pole edge and does not turn round the pole by itself.'],
  cape: [...CLOTH, 'Very loose clothes in a character file can poke through the cape by a couple of centimetres.', 'With a live camera behind the character, the cape may not match the picture exactly.'],
  cloth: [...CLOTH, 'A cone, ring or bowl is treated as a box when the cloth lands on it.', 'A long thin cloth can slip through a very small object.'],

  // fire, smoke, water
  'smoke-fire-3d': [...GAS, 'The smoke does not flow around objects.'],
  'explosion-3d': [...GAS],
  'liquid-3d': ['It cannot loop smoothly: it starts again at every loop.', 'Without a suitable graphics card it runs on the processor, slower and with at most about 8,000 particles.'],
  physics: ['It cannot loop smoothly: it starts again at every loop.'],

  // 3D scene
  'scene-3d': [
    'Raytraced: no focus blur, and no bright light patterns behind glass.',
    'Raytraced: at most 16 pictures on models, each read at 1024 pixels.',
    'Raytraced: Toon, Matcap, Hologram and Wire materials get no raytraced shadows on themselves.',
  ],

  // text
  text: ['The command line cannot draw fonts: the text comes out empty there. Export from the app instead.'],

  // time and colour
  'frame-interleave': ['Picture only: take the sound from one of the clips.'],
  dither: ['On very large pictures the error-diffusion methods switch to an ordered pattern.'],
};
