import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary, type UploadApiOptions } from 'cloudinary';
import { Readable } from 'node:stream';
import type { EnvConfig } from '../../config/env.schema.js';
import {
  UPLOAD_MEDIA_RULES,
  type CloudinaryUploadResult,
  type UploadedFilePayload,
  type UploadMediaType,
} from './upload.types.js';

@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);
  private readonly configured: boolean;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    const cloudName = this.configService.get('CLOUDINARY_CLOUD_NAME', {
      infer: true,
    });
    const apiKey = this.configService.get('CLOUDINARY_API_KEY', {
      infer: true,
    });
    const apiSecret = this.configService.get('CLOUDINARY_API_SECRET', {
      infer: true,
    });

    if (cloudName && apiKey && apiSecret) {
      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
        secure: true,
      });
      this.configured = true;
    } else {
      this.configured = false;
      this.logger.warn(
        'Cloudinary credentials are not fully configured in .env. Media uploads will fail until CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are set.',
      );
    }
  }

  validateFile(file: UploadedFilePayload, fileType: UploadMediaType): void {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('A non-empty file is required for upload');
    }

    const rule = UPLOAD_MEDIA_RULES[fileType];
    if (file.size > rule.maxBytes) {
      const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
      throw new BadRequestException(
        `${fileType} "${file.originalname}" exceeds the ${maxMb}MB size limit`,
      );
    }

    const ext = file.originalname.split('.').pop()?.toLowerCase();
    if (ext && !rule.formats.includes(ext)) {
      throw new BadRequestException(
        `Invalid ${fileType} format ".${ext}". Allowed: ${rule.formats.join(', ')}`,
      );
    }
  }

  async uploadFile(
    file: UploadedFilePayload,
    fileType: UploadMediaType = 'image',
    folder?: string,
  ): Promise<CloudinaryUploadResult> {
    this.assertConfigured();
    this.validateFile(file, fileType);

    const targetFolder = folder
      ? `goalshare/${folder.replace(/^\/+|\/+$/g, '')}`
      : `goalshare/${fileType}s`;

    const uploadOptions: UploadApiOptions = {
      folder: targetFolder,
      use_filename: true,
      unique_filename: true,
      overwrite: false,
      access_mode: 'public',
    };

    if (fileType === 'image') {
      uploadOptions.resource_type = 'image';
      uploadOptions.transformation = [{ quality: 'auto', fetch_format: 'auto' }];
    } else if (fileType === 'video') {
      uploadOptions.resource_type = 'video';
      uploadOptions.eager = [{ quality: 'auto', format: 'mp4' }];
      uploadOptions.eager_async = true;
    } else if (fileType === 'pdf') {
      uploadOptions.resource_type = 'raw';
      uploadOptions.format = 'pdf';
      uploadOptions.type = 'upload';
    } else if (fileType === 'voice') {
      uploadOptions.resource_type = 'video';
      uploadOptions.format = 'mp3';
    }

    return new Promise<CloudinaryUploadResult>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        uploadOptions,
        (error, result) => {
          if (error || !result?.secure_url) {
            const reason =
              error?.message ?? 'Cloudinary returned an empty upload result';
            this.logger.error(
              `Cloudinary upload failed (${fileType}, ${file.originalname}): ${reason}`,
            );
            reject(
              new BadRequestException(
                `Failed to upload ${fileType} to Cloudinary: ${reason}`,
              ),
            );
            return;
          }

          resolve({
            url: result.secure_url,
            publicId: result.public_id,
            resourceType: result.resource_type || fileType,
            bytes: result.bytes,
            format: result.format,
          });
        },
      );

      Readable.from(file.buffer).pipe(uploadStream);
    });
  }

  /**
   * Uploads multiple files concurrently and rolls back already-uploaded assets
   * on Cloudinary if any single file fails.
   */
  async uploadMany(
    files: UploadedFilePayload[],
    fileType: UploadMediaType = 'image',
    folder?: string,
  ): Promise<CloudinaryUploadResult[]> {
    if (files.length === 0) {
      throw new BadRequestException('At least one file is required for upload');
    }

    for (const file of files) {
      this.validateFile(file, fileType);
    }

    const settled = await Promise.allSettled(
      files.map((file) => this.uploadFile(file, fileType, folder)),
    );

    const successes: CloudinaryUploadResult[] = [];
    let firstError: unknown = null;

    for (const item of settled) {
      if (item.status === 'fulfilled') {
        successes.push(item.value);
      } else if (!firstError) {
        firstError = item.reason;
      }
    }

    if (firstError) {
      await Promise.all(
        successes.map((uploaded) =>
          this.deleteFile(uploaded.publicId, uploaded.resourceType),
        ),
      );
      throw firstError;
    }

    return successes;
  }

  async deleteFile(
    publicId: string | null | undefined,
    resourceType: string = 'image',
  ): Promise<void> {
    if (!publicId || !this.configured) {
      return;
    }

    try {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to delete Cloudinary asset "${publicId}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private assertConfigured(): void {
    if (!this.configured) {
      throw new InternalServerErrorException(
        'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in .env.',
      );
    }
  }
}
