import type { MediaProviderCapabilityInfo } from '../../src/shared/types';
import { directUrlProvider } from './providers/directUrlProvider';
import { dropboxProvider } from './providers/dropboxProvider';
import { facebookProvider } from './providers/facebookProvider';
import { googleDriveProvider } from './providers/googleDriveProvider';
import { googleSlidesProvider } from './providers/googleSlidesProvider';
import { onedriveProvider } from './providers/onedriveProvider';
import { vimeoProvider } from './providers/vimeoProvider';
import { youtubeProvider } from './providers/youtubeProvider';
import type { MediaProvider } from './types';

const REGISTERED_PROVIDERS: MediaProvider[] = [
  youtubeProvider,
  vimeoProvider,
  facebookProvider,
  googleSlidesProvider,
  googleDriveProvider,
  dropboxProvider,
  onedriveProvider,
  directUrlProvider, // Fallback direct file handler must remain last
];

export function resolveProviderForUrl(url: URL): MediaProvider {
  for (const provider of REGISTERED_PROVIDERS) {
    if (provider.canHandle(url)) {
      return provider;
    }
  }
  return directUrlProvider;
}

export function getProviderById(id: string): MediaProvider | null {
  return REGISTERED_PROVIDERS.find((p) => p.id === id) || null;
}

export function listProviderCapabilities(): MediaProviderCapabilityInfo[] {
  return REGISTERED_PROVIDERS.map((p) => {
    const auth = p.authenticate();
    return {
      ...p.capabilities,
      envVars: p.capabilities.envVars.map((ev) => ({
        ...ev,
        configured: auth.configuredEnvVars.includes(ev.name),
      })),
    };
  });
}
