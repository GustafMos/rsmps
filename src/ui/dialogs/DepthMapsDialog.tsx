import { useApp } from '../store/context';
import { useSelector } from '../store/createStore';
import { cancelDepthMaps, depthMapsStore } from '../store/depthMaps';
import { DEPTH_ANYTHING_V2_SMALL_ID, modelEntry } from '../../io/model-catalogue';
import { DepthMapsProgress } from '../inspector/DepthMapsPanel';
import { Dialog } from './Dialog';
import { showModel } from './AiModelsSection';

/** "Make depth maps" while it runs, and why it cannot. Closing it is Cancel. */
export function DepthMapsDialog() {
  const app = useApp();
  const job = useSelector(depthMapsStore, (s) => s.job);
  if (!job) return null;
  const close = () => cancelDepthMaps(app);
  const m = modelEntry(DEPTH_ANYTHING_V2_SMALL_ID)!;
  return (
    <Dialog
      title="Make depth maps"
      width={420}
      onClose={close}
      footer={
        <>
          <button className="rs-btn" onClick={close}>{job.state === 'running' || job.state === 'no-model' ? 'Cancel' : 'Close'}</button>
          {job.state === 'no-model' && (
            <button
              className="rs-btn rs-btn--primary"
              title="Opens Plugins, AI models, where you press Download. Nothing is downloaded before that."
              onClick={() => {
                cancelDepthMaps(app);
                showModel(DEPTH_ANYTHING_V2_SMALL_ID);
                app.ed.openDialog('plugins');
              }}
            >
              Get the model
            </button>
          )}
        </>
      }
    >
      {job.state === 'running' && <DepthMapsProgress job={job} />}
      {job.state === 'no-model' && (
        <>
          <p>The AI depth model is not on this computer yet.</p>
          <p className="rs-insp__hint">{m.sizeLabel}, {m.license.name}, from {m.host}. Download it, then press Make depth maps again. It runs here and nothing is uploaded.</p>
        </>
      )}
      {job.state === 'no-runtime' && <p>AI depth runs only in the app.</p>}
      {job.state === 'error' && <p role="alert">{job.text}</p>}
    </Dialog>
  );
}
