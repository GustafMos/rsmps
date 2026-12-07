/**
 * Every link the update notice uses, in one place.
 *
 * DOWNLOAD_URL: where "Get it" goes: the RSMPS page on Gumroad, where the installer is (pay what you want, free is fine).
 * Set it to null to send "Get it" to the GitHub release page instead. https only.
 */
export const DOWNLOAD_URL: string | null = 'https://ripscorpy.gumroad.com/l/rsmps';

/** The one URL the desktop app asks, once a day, whether a newer version exists. */
export const LATEST_RELEASE_API = 'https://api.github.com/repos/GustafMos/rsmps/releases/latest';

/** Asked instead of the one above when "Get beta updates" is on: the newest few releases, test builds included. */
export const RELEASES_API = 'https://api.github.com/repos/GustafMos/rsmps/releases?per_page=10';

/** The only github.com pages the notice may open ("What's new", and "Get it" while DOWNLOAD_URL is null). */
export const RELEASE_URL_PREFIX = 'https://github.com/GustafMos/rsmps/';

/** The support page (one-time or monthly). Opened by the "Thanks for using RSMPS" box after an install or update, and by File > Support RSMPS. */
export const FUND_URL = 'https://fund.scorpy.rip';

/** The community Discord invite: "Want to help shape RSMPS? Join the Discord". Not a payment link, so the Google Play build keeps it. */
export const DISCORD_URL = 'https://discord.gg/C7T4VwdD88';
