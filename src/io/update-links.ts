/**
 * Every link the update notice uses, in one place.
 *
 * DOWNLOAD_URL: where "Get it" goes. Fill it in (https only) when a download page exists; until then "Get it" opens the
 * GitHub release page.
 */
export const DOWNLOAD_URL: string | null = null;

/** The one URL the desktop app asks, once a day, whether a newer version exists. */
export const LATEST_RELEASE_API = 'https://api.github.com/repos/GustafMos/rsmps/releases/latest';

/** The only github.com pages the notice may open ("What's new", and "Get it" while DOWNLOAD_URL is null). */
export const RELEASE_URL_PREFIX = 'https://github.com/GustafMos/rsmps/';

/** The support page (one-time or monthly). Opened by the "Thanks for using RSMPS" box after an install or update, and by File > Support RSMPS. */
export const FUND_URL = 'https://fund.scorpy.rip';
