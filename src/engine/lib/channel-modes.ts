/** Split Channels and Join Channels share these: the two ways to take a picture apart, and what the sockets are called in each. */
export const CHANNEL_MODES = [
  { value: 'rgb', label: 'Red, green, blue' },
  { value: 'ycc', label: 'Brightness and color' },
] as const;

/** Output labels per mode: the sockets keep their ids, only the words change. */
export const CHANNEL_LABELS: Record<string, [string, string, string, string]> = {
  rgb: ['Red', 'Green', 'Blue', 'Alpha'],
  ycc: ['Brightness', 'Blue difference', 'Red difference', 'Alpha'],
};

