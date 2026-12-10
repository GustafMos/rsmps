import { FILL_CACHE_HINT, fillCacheText } from '../../io/fill-cache';
import { useApp, usePlayer } from '../store/context';

/**
 * "Fill cache": a switch next to the green cached-frames bar. On, the app draws every frame once in the background until the whole bar is
 * green (paused: straight away; playing: only in spare time). The line beside it says where it is, in plain words.
 * `compact` (phone): a small button that shows the short progress instead of the long sentence.
 */
export function FillCacheSwitch({ compact = false }: { compact?: boolean }) {
  const { io } = useApp();
  const fc = usePlayer((s) => s.fillCache);
  const text = fillCacheText(fc, compact);
  const tip = `${FILL_CACHE_HINT}${fc.on && text ? `\n\n${fillCacheText(fc)}` : ''}`;
  const toggle = () => io.player.setFillCache(!fc.on);
  if (compact) {
    return (
      <button
        className={`rs-btn rs-ptp__fill${fc.on ? ' is-on' : ''}${fc.state === 'unavailable' || fc.state === 'full' ? ' is-warn' : ''}`}
        onClick={toggle}
        role="switch"
        aria-checked={fc.on}
        aria-label={`Fill cache ${fc.on ? 'on' : 'off'}. ${fillCacheText(fc)}`}
        title={tip}
      >
        <span className="rs-ptp__fillname">Fill</span>
        <span className="rs-ptp__fillstate">{fc.on && text ? text : 'cache'}</span>
      </button>
    );
  }
  return (
    <div className="rs-tp__fillwrap">
      <button className={`rs-btn rs-tp__fill${fc.on ? ' is-on' : ''}`} onClick={toggle} role="switch" aria-checked={fc.on} title={tip}>
        <span>FILL CACHE</span>
      </button>
      {fc.on && text && (
        <span className={`rs-tp__fillnote${fc.state === 'unavailable' || fc.state === 'full' ? ' is-warn' : ''}`} title={text} role="status">
          {text}
        </span>
      )}
    </div>
  );
}
