import { linkLabel, linkLevel, linkSentence, type LinkHealth } from '../../io/link-health';

/** A small greyscale chip with the route and delay of one phone or screen ("Wi-Fi · 40 ms"), and a dot: ok / slow / bad. Nothing while not measured. */
export function LinkChip({ link, via }: { link: LinkHealth | null | undefined; via?: string }) {
  // `via`: "via Screen 2 · 80 ms", for a Screen Wall screen that another screen passes the picture on to
  const label = via || linkLabel(link);
  if (!label) return null;
  const sentence = via ? `${link ? linkSentence(link) : 'Connection not measured yet'}. The picture comes through another screen (${via.replace(' · ', ', delay about ')}).` : linkSentence(link);
  return (
    <span className="rs-link" role="img" aria-label={sentence} title={sentence} data-link-route={link?.route ?? 'unknown'}>
      <span className={`rs-link__dot is-${link ? linkLevel(link) : 'ok'}`} aria-hidden="true" />
      {label}
    </span>
  );
}
