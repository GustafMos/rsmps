/**
 * Every link the update notice uses, in one place.
 *
 * DOWNLOAD_URL: where "Get it" goes: the RSMPS page on Gumroad, where the installer is (pay what you want, free is fine).
 * Set it to null to send "Get it" to the GitHub release page instead. https only.
 */
export const DOWNLOAD_URL: string | null = 'https://ripscorpy.gumroad.com/l/rsmps';

/** The one URL the desktop app asks, once a day, whether a newer version exists. */
export const LATEST_RELEASE_API = 'https://api.github.com/repos/GustafMos/rsmps/releases/latest';

/** The only github.com pages the notice may open ("What's new", and "Get it" while DOWNLOAD_URL is null). */
export const RELEASE_URL_PREFIX = 'https://github.com/GustafMos/rsmps/';

/** The support page (one-time or monthly). Opened by the "Thanks for using RSMPS" box after an install or update, and by File > Support RSMPS. */
export const FUND_URL = 'https://fund.scorpy.rip';
