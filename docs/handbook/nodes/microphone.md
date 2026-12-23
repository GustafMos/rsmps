# Microphone

_Audio Source_

Brings your microphone into the project. It goes into the stream and recordings without you having to hear it.

## How to use

1. Add a Microphone and allow it when your browser asks.
2. Wire Audio to an Audio Output, or through effects (reverb, echo...) and then to the Audio Output. Now it is in the stream and in recordings.
3. Tick Hear it if you also want it on your speakers. Use headphones, or you will get an echo.

## In more detail

Live input from your microphone. Feed it to effects, or convert it to MIDI to play a synth.

## Settings

- **Microphone**: Leave on "System default" or pick one of your microphones. Each microphone node can use a different one. A device chosen from the ones connected to this computer.
- **Input gain**: Starts at 0 dB. Goes from -40 to 40.
- **Hear it**: Play this microphone on your speakers too. Off: it still goes through your effects to the Audio Output, the stream and recordings — you just don't hear it (no echo). A switch, off to start with.
- **Echo cancellation**: Off by default: browser processing damages singing and pitch tracking. A switch, off to start with.
- **Noise suppression**: A switch, off to start with.
- **Automatic volume**: A switch, off to start with.
- **Noise gate**: A switch, off to start with.
- **Gate level**: Starts at -50 dB. Goes from -90 to -10.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Audio](../wires/audio.md): Sound.
- [Tap (for reacting to sound)](../wires/audio.md): Sound.

## Known limitations

Live only. To export the sound, record it first, for example on an Audio Timeline.

## Connect next

- [Audio Output](audio-out.md)
