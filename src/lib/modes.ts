/** Firebase AI Logic inference modes, as plain strings so the first screen doesn't load the SDK (values match firebase/ai). */
export const InferenceMode = {
  PREFER_ON_DEVICE: 'prefer_on_device',
  ONLY_ON_DEVICE: 'only_on_device',
  ONLY_IN_CLOUD: 'only_in_cloud',
  PREFER_IN_CLOUD: 'prefer_in_cloud',
} as const;
export type InferenceMode = (typeof InferenceMode)[keyof typeof InferenceMode];
