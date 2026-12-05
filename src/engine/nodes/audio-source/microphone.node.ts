import { defineNode } from '../../define';
import { liveInputKernel } from '../../audio/live-input';

/**
 * Live microphone. Silent in exports (live sources render as silence).
 * "Audio" always carries the microphone, through your effects to the Audio Output, the stream and recordings.
 * "Hear it" only decides whether it is also played on the speakers (see AudioKernel.liveInput: the host keeps two
 * mixes). "Tap" is the same signal, kept for older projects.
 */
export default defineNode({
  id: 'microphone',
  title: 'Microphone',
  category: 'audio-source',
  description: 'Live input from your microphone. Feed it to effects, or convert it to MIDI to play a synth.',
  keywords: ['mic', 'input', 'voice', 'record', 'live', 'sing'],
  guide: {
    does: 'Brings your microphone into the project. It goes into the stream and recordings without you having to hear it.',
    steps: [
      'Add a Microphone and allow it when your browser asks.',
      'Wire Audio to an Audio Output, or through effects (reverb, echo...) and then to the Audio Output. Now it is in the stream and in recordings.',
      'Tick Hear it if you also want it on your speakers. Use headphones, or you will get an echo.',
    ],
    seeAlso: ['audio-out'],
  },
  inputs: {},
  outputs: {
    audio: { type: 'audio', label: 'Audio' },
    tap: { type: 'audio', label: 'Tap (for reacting to sound)' },
  },
  params: {
    device: { type: 'device', device: 'audio-input', default: '', label: 'Microphone', hint: 'Leave on "System default" or pick one of your microphones. Each microphone node can use a different one.' },
    gain: { type: 'number', default: 0, min: -40, max: 40, step: 0.1, unit: 'db', label: 'Input gain' },
    monitor: { type: 'bool', default: false, label: 'Hear it', hint: 'Play this microphone on your speakers too. Off: it still goes through your effects to the Audio Output, the stream and recordings — you just don\'t hear it (no echo).' },
    echoCancellation: { type: 'bool', default: false, label: 'Echo cancellation', group: 'Browser processing', hint: 'Off by default: browser processing damages singing and pitch tracking.' },
    noiseSuppression: { type: 'bool', default: false, label: 'Noise suppression', group: 'Browser processing' },
    autoGainControl: { type: 'bool', default: false, label: 'Automatic volume', group: 'Browser processing' },
    gate: { type: 'bool', default: false, label: 'Noise gate' },
    gateThreshold: { type: 'number', default: -50, min: -90, max: -10, step: 0.5, unit: 'db', label: 'Gate level', visibleIf: (p) => !!p.gate },
  },
  summary: (p) => `${p.gain >= 0 ? '+' : ''}${p.gain.toFixed(0)} dB${p.gate ? ' · gate' : ''}${p.monitor ? ' · heard' : ''}`,
  audio: liveInputKernel,
});
