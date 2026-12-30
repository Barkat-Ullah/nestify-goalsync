import { BadRequestException } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js';

export type UploadMediaType = 'image' | 'video' | 'pdf' | 'voice';

export interface UploadedFilePayload {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  resourceType: string;
  bytes?: number;
  format?: string;
}

export interface MediaRule {
  maxBytes: number;
  formats: readonly string[];
  mimes: readonly string[];
}

export const UPLOAD_MEDIA_RULES: Record<UploadMediaType, MediaRule> = {
  image: {
    maxBytes: 10 * 1024 * 1024, // 10 MB
    formats: ['jpg', 'jpeg', 'png', 'webp', 'heic'],
    mimes: [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/heic',
    ],
  },
  video: {
    maxBytes: 100 * 1024 * 1024, // 100 MB
    formats: ['mp4', 'mov', 'avi', 'webm'],
    mimes: ['video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/webm'],
  },
  pdf: {
    maxBytes: 25 * 1024 * 1024, // 25 MB
    formats: ['pdf'],
    mimes: ['application/pdf'],
  },
  voice: {
    maxBytes: 25 * 1024 * 1024, // 25 MB
    formats: ['webm', 'mp3', 'm4a', 'wav', 'ogg', 'opus'],
    mimes: [
      'audio/webm',
      'audio/mpeg',
      'audio/mp4',
      'audio/x-m4a',
      'audio/wav',
      'audio/ogg',
      'audio/opus',
    ],
  },
};

/**
 * Builds NestJS Multer options using memoryStorage (default when `dest` and
 * `storage` are omitted) with MIME allowlist and file size caps.
 */
export function createMulterOptions(
  allowedTypes: UploadMediaType[] = ['image'],
  maxFileSizeBytes?: number,
): MulterOptions {
  const allowedMimes = new Set<string>(
    allowedTypes.flatMap((type) => UPLOAD_MEDIA_RULES[type].mimes),
  );
  const computedMaxBytes =
    maxFileSizeBytes ??
    Math.max(...allowedTypes.map((type) => UPLOAD_MEDIA_RULES[type].maxBytes));

  return {
    limits: {
      fileSize: computedMaxBytes,
    },
    fileFilter: (_req, file, callback) => {
      if (allowedMimes.has(file.mimetype)) {
        callback(null, true);
        return;
      }

      callback(
        new BadRequestException(
          `Invalid file type "${file.mimetype}". Allowed MIME types: ${Array.from(allowedMimes).join(', ')}`,
        ),
        false,
      );
    },
  };
}
