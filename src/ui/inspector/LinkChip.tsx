import { linkLabel, linkLevel, linkSentence, type LinkHealth } from '../../io/link-health';

/** A small greyscale chip with the route and delay of one phone or screen ("Wi-Fi · 40 ms"), and a dot: ok / slow / bad. Nothing while not measured. */
export function LinkChip({ link }: { link: LinkHealth | null | undefined }) {
  const label = linkLabel(link);
  if (!link || !label) return null;
  const sentence = linkSentence(link);
  return (
    <span className="rs-link" role="img" aria-label={sentence} title={sentence} data-link-route={link.route}>
      <span className={`rs-link__dot is-${linkLevel(link)}`} aria-hidden="true" />
      {label}
    </span>
  );
}
