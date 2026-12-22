import { createPortal } from 'react-dom';
import { fedByLiveDepth } from '../lib/depthGuess';
import { useDepthGuess } from '../lib/useDepthModel';
import { Icon } from '../components/Icon';
import { showModel } from '../dialogs/AiModelsSection';
import { DEPTH_ANYTHING_V2_SMALL_ID } from '../../io/model-catalogue';
import { useApp, useEd } from '../store/context';
import { useDockElement } from './toolDock';

/**
 * Says under the picture that what is shown comes from a Live Depth guess, with the way to the model. Editor chrome only: it is not part of the
 * picture, so no Output window, stream, recording or export ever has it.
 */
export function DepthGuessNotice() {
  const { ed } = useApp();
  const guess = useDepthGuess();
  const fed = useEd((s) => !!s.viewedNodeId && fedByLiveDepth(s.graph, s.viewedNodeId));
  const dock = useDockElement(); // the bar under the picture: nothing lies over it, on a phone or on a computer
  if (!guess || !fed || !dock) return null;
  const why = guess.why === 'no-runtime' ? 'AI depth runs only in the app' : guess.why === 'downloading' ? `the depth model is downloading, ${guess.pct}%` : 'the depth model is not downloaded';
  return createPortal(
    <div className="rs-viewer__guess" role="status" data-nodrag data-depth-guess={guess.why}>
      <span className="rs-viewer__guesstext">
        <Icon name="warn" size={16} />
        <span>Live Depth is only guessing: {why}</span>
      </span>
      {guess.why === 'no-model' && (
        <button
          className="rs-btn rs-btn--primary"
          title="Opens Plugins, AI models, where you press Download. Nothing is downloaded before that."
          onClick={() => {
            showModel(DEPTH_ANYTHING_V2_SMALL_ID);
            ed.openDialog('plugins');
          }}
        >
          Get the model
        </button>
      )}
    </div>,
    dock,
  );
}
