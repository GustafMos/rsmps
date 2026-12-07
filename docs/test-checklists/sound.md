# Sound checklist

Tick Desktop and Phone for each step. If a step fails, use the [Beta problem form](https://github.com/GustafMos/rsmps/issues/new?template=beta-bug.yml) and name this checklist and the step number. Use headphones or turn the volume up.

| # | Do this | You should see | Desktop | Phone |
|---|---|---|---|---|
| 1 | Open File > New from template… (phone: More > New from template…) and pick "Pulse to the beat" (group Audio-reactive). | A circle that swells with the loudness of your clip. It needs a clip with sound dropped on the Media In node. | [ ] | [ ] |
| 2 | Drop a music clip on the Media In node and press Play. | You hear the music and the circle pulses with it. | [ ] | [ ] |
| 3 | Open the template "Spiral that wobbles with the music". | A spiral picture with a Tone Generator. You hear a tone and the edges move with it. | [ ] | [ ] |
| 4 | Open File > New project (new tab) and tap "Only an Output". | A graph with just an Output node. | [ ] | [ ] |
| 5 | Add an Audio File node, load a song, and wire it to an Audio Output node. | Press Play and you hear the song. | [ ] | [ ] |
| 6 | Select the Audio Output node and change Master volume. | The sound gets louder or quieter. | [ ] | [ ] |
| 7 | Add an Audio Echo node between Audio File and Audio Output. | The song now has an echo. Wire it around the Echo to remove it. | [ ] | [ ] |
| 8 | Add a Microphone node and wire it to the same Audio Output. Allow the mic when asked. | You hear your own voice with the song. | [ ] | [ ] |
| 9 | Add a Tone Generator node and wire it to the Audio Output as well. | You hear the tone mixed with the rest. | [ ] | [ ] |
| 10 | (desktop app only) Click Go live in the bar under the picture. Set a destination, start the stream, then plug a music file (Media In with a song, or an Audio File node) into the Audio Output. | You still hear the mic and the music on the stream. Nothing goes silent. End the stream when done. | [ ] | [ ] |
| 11 | (desktop app only) End the stream and press Play again. | Sound still plays after the stream ends. | [ ] | [ ] |
| 12 | Click Export (phone: More > Export…) and pick the sound file format set on the Audio Output node. | A sound file is made and plays your mix. | [ ] | [ ] |
| 13 | Save with File > Save… (phone: More > Save…), close the tab, then reopen with File > Open file in a new tab…. | The nodes come back and the sound plays. | [ ] | [ ] |

Back to the [list of checklists](README.md).
