import type {
  EmbedConfiguration,
  MediaAnalysisResult,
  MediaCompatibilityStatus,
  MediaProviderCapabilityInfo,
  MediaProviderId,
  MediaSourceMetadata,
  MediaStorageStatus,
  MediaType,
  PlaybackStrategy,
} from '../../src/shared/types';

export interface ProviderValidationResult {
  valid: boolean;
  normalizedUrl: string;
  errorCode?: MediaAnalysisResult['errorCode'];
  errorMessage?: string;
  errorMessageAr?: string;
}

export interface ProviderAuthStatus {
  authenticated: boolean;
  requiresAuthForPrivate: boolean;
  configuredEnvVars: string[];
  missingEnvVars: string[];
}

export interface ImportExecutionOptions {
  preferEmbed?: boolean;
  tempDir: string;
  maxBytes: number;
  onProgress?: (stage: {
    status: 'analyzing' | 'fetching_metadata' | 'downloading' | 'processing';
    stageLabel: string;
    bytesDownloaded?: number;
    totalBytes?: number | null;
  }) => void;
}

export interface ProviderImportResult {
  storageStatus: MediaStorageStatus;
  mediaType: MediaType;
  title: string;
  description: string;
  creator: string;
  sourceUrl: string;
  originalUrl?: string;
  normalizedUrl: string;
  providerContentId?: string | null;
  playbackStrategy?: PlaybackStrategy;
  compatibilityStatus?: MediaCompatibilityStatus;
  embedUrl?: string;
  externalThumbnailUrl?: string | null;
  downloadedTempPath?: string;
  originalFilename?: string;
  mimeType: string;
  fileExt: string;
  durationMs?: number;
  width?: number;
  height?: number;
  warnings: string[];
  sourceMetadata?: MediaSourceMetadata;
}

export interface MediaProvider {
  id: MediaProviderId;
  displayName: string;
  capabilities: MediaProviderCapabilityInfo;
  canHandle(url: URL): boolean;
  validate(url: URL): Promise<ProviderValidationResult>;
  authenticate(): ProviderAuthStatus;
  getMetadata(url: URL): Promise<MediaAnalysisResult>;
  getPreview(url: URL): Promise<{ thumbnailUrl: string | null; embedUrl?: string | null }>;
  getEmbedConfiguration(url: URL): EmbedConfiguration | null;
  importMedia(url: URL, options: ImportExecutionOptions): Promise<ProviderImportResult>;
}
