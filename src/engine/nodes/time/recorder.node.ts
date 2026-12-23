import { defineNode } from '../../define';
import { defineAudio } from '../../audio/types';

/**
 * Records what flows through it, live, into a clip in Media: the picture wired into it, with the sound that is playing.
 *
 * The node itself only passes its picture on, so it can sit anywhere in a chain (record the raw camera AND the finished look with
 * two of them). The recording is made by the app (src/ui/store/recorder.ts): the Record button in the inspector shows this node
 * in the viewer, starts playback and records. Exports are not affected.
 *
 * `quality` decides how the clip is made:
 *  - seen: what the viewer shows is recorded as it happens. Instant, but only as smooth as the preview;
 *  - smooth: the live pictures that feed this node (cameras, streams) are recorded as they come in, and the effects are rendered
 *    onto them when the recording stops, every frame at the time it was seen at. Smooth on a slow device; the rendering takes a while;
 *  - auto: smooth when a camera or live stream feeds the Recorder (on every device), as seen otherwise (quietly).
 *
 * For smooth takes, `render` picks the settings the clip is made with (every node at its finest, or as they are in the preview), and
 * `whenDone` whether the clip is made at all or a copy of the project is opened with the raw clips in place of the cameras.
 *
 * `time` decides what the clock does while recording:
 *  - loop: the project plays as usual, repeating at its length;
 *  - run: time runs on past the project length until Stop (the player's "run on" mode, Loop off): motion that follows the clock
 *    keeps going and stepped randomness keeps finding new values instead of repeating every loop.
 */
export default defineNode({
  id: 'recorder',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Recorder',
  category: 'time',
  description: 'Records the picture wired into it, live, with the sound wired into it (or the sound that is playing), into a clip in Media. Passes the picture on unchanged, so it can sit anywhere in a chain. Press Record in its settings to make a clip, or the camera button to save one picture.',
  keywords: ['record', 'capture', 'live', 'take', 'performance', 'jam', 'screen record', 'save clip', 'recorder output', 'endless', 'run on', 'picture', 'snapshot', 'still', 'photo', 'screenshot'],
  guide: {
    does: 'Records the picture (and sound) that go through it into a clip in Media, and passes the picture on unchanged.',
    steps: [
      'Wire the picture you want to record into Image. The node can sit anywhere in a chain.',
      'Wire a sound into Sound, or leave it empty to record the sound that is playing.',
      'Open its settings and press Record. The finished clip appears in Media.',
      'Press the camera button next to Record to save one picture.',
    ],
    needs: [
      { input: 'image', hint: 'The picture to record.' },
    ],
    seeAlso: ['media-in', 'image-out'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' }, audio: { type: 'audio', label: 'Sound' } },
  outputs: { image: { type: 'image', label: 'Image' }, audio: { type: 'audio', label: 'Sound' } },
  params: {
    quality: {
      type: 'enum',
      default: 'auto',
      label: 'Recording mode',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'smooth', label: 'Smooth, effects after' },
        { value: 'seen', label: 'As seen, instant' },
      ],
      hint: 'Smooth, effects after: records the camera itself at its full frame rate and renders the effects onto it when you stop. The clip is smooth even when the preview stutters; the rendering takes a while. As seen, instant: records exactly what the viewer shows, stutters included; changes you make while recording are in the clip. Automatic: smooth when a camera or live stream feeds the Recorder, as seen otherwise.',
    },
    render: {
      type: 'enum',
      default: 'best',
      label: 'Render quality',
      options: [
        { value: 'best', label: 'Best' },
        { value: 'preview', label: 'Same as preview' },
      ],
      hint: 'Best: when you stop, the clip is made with every node at its finest settings, however low you set them to keep the preview smooth; it takes longer. Switch a node off in the list to keep its setting, when the low quality is the look. Same as preview: made with exactly the settings you have now, quicker.',
      visibleIf: (p) => p.quality !== 'seen',
    },
    whenDone: {
      type: 'enum',
      default: 'render',
      label: 'When you stop',
      options: [
        { value: 'render', label: 'Make the clip' },
        { value: 'project', label: 'Open new project' },
      ],
      hint: 'Make the clip renders it right away. Open new project: skips the rendering and opens a copy of this project where the camera is replaced by the clip it recorded, so you can change effects and export at the best quality later.',
      visibleIf: (p) => p.quality !== 'seen',
    },
    time: {
      type: 'enum',
      default: 'run',
      label: 'While recording',
      options: [
        { value: 'run', label: 'Time runs on' },
        { value: 'loop', label: 'Loop the project' },
      ],
      hint: 'Time runs on: the clock keeps going until you stop, so effects keep changing instead of repeating every loop (the project plays with Loop off; movements that are a cycle by nature, like a spin, still come round). Loop the project: plays as usual, repeating at the project length.',
    },
    sound: { type: 'bool', default: true, label: 'Record sound', hint: 'With a sound wired into this node: records exactly that sound, whether or not you also hear it. With nothing wired in: records the sound that is playing (what the Audio Output plays). Needs audio to be on: Enable audio.' },
    download: { type: 'bool', default: true, label: 'Save as a file', hint: 'When you stop, the clip is also saved as a video file on this device (the Downloads folder), ready to share. It is added to Media either way.' },
    size: {
      type: 'enum',
      default: '1920',
      label: 'Clip size',
      options: [
        { value: '1280', label: 'Up to 1280 px' },
        { value: '1920', label: 'Up to 1920 px' },
        { value: '3840', label: 'Up to 3840 px' },
      ],
      hint: 'Longest side of the clip. As seen: the recording is what the viewer shows, so a low preview scale gives a soft clip: raise it for a sharp one. Smooth: the clip is rendered at full quality whatever the preview scale is.',
    },
    detail: {
      type: 'enum',
      default: 'high',
      label: 'Picture quality',
      options: [
        { value: 'high', label: 'High' },
        { value: 'best', label: 'Best, bigger files' },
        { value: 'standard', label: 'Smaller files' },
      ],
      hint: 'How much data the clip gets. It is picked from the clip size and frame rate for you. High keeps camera detail clean. Best is for grainy or busy pictures and fast motion; the files are almost twice as big. Smaller files may look blocky. A recording stops by itself at 1.5 GB: at 1920 x 1080 and 25 pictures a second that is roughly 9 minutes on High and roughly 5 minutes on Best.',
    },
    keepRaw: { type: 'bool', default: true, label: 'Keep raw clips', hint: 'Smooth recordings: the untouched camera clips stay in Media after the clip is rendered, so you can put them in a Media In and try other effects on the same take. Off: they are removed once the clip is made (they are always kept when rendering fails or is cancelled).' },
  },
  summary: (p) => `${p.time === 'run' ? 'time runs on' : 'loops'}${p.sound ? ' · with sound' : ''}`,
  render(ctx) {
    return { image: ctx.in.image };
  },
  // The sound side only passes the sound on. `recordTap` puts what is wired in on the host's record bus, which is what
  // the recording carries; `runWhenFed` keeps it running when nothing downstream listens.
  audio: {
    ...defineAudio({
      create: () => ({}),
      process(_st, io) {
        const src = io.in.audio;
        if (!src) return;
        io.out.audio[0].set(src[0].subarray(0, io.frames));
        io.out.audio[1].set(src[1].subarray(0, io.frames));
      },
    }),
    runWhenFed: true,
    recordTap: true,
  },
});
