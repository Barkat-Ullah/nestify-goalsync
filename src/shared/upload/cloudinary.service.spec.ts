import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UploadedFilePayload } from './upload.types.js';

const { configMock, uploadStreamMock, destroyMock } = vi.hoisted(() => ({
  configMock: vi.fn(),
  uploadStreamMock: vi.fn(),
  destroyMock: vi.fn(),
}));

vi.mock('cloudinary', () => ({
  v2: {
    config: configMock,
    uploader: {
      upload_stream: uploadStreamMock,
      destroy: destroyMock,
    },
  },
}));

import { CloudinaryService } from './cloudinary.service.js';

function createSampleFile(
  overrides: Partial<UploadedFilePayload> = {},
): UploadedFilePayload {
  const buffer = Buffer.from('fake-image-bytes');
  return {
    fieldname: 'image',
    originalname: 'dream-car.png',
    encoding: '7bit',
    mimetype: 'image/png',
    size: buffer.length,
    buffer,
    ...overrides,
  };
}

describe('CloudinaryService', () => {
  let service: CloudinaryService;

  beforeEach(() => {
    vi.clearAllMocks();
    destroyMock.mockResolvedValue({ result: 'ok' });

    const mockConfigService = {
      get: vi.fn((key: string) => {
        const map: Record<string, string> = {
          CLOUDINARY_CLOUD_NAME: 'test-cloud',
          CLOUDINARY_API_KEY: 'test-key',
          CLOUDINARY_API_SECRET: 'test-secret',
        };
        return map[key];
      }),
    } as unknown as ConfigService<never, true>;

    service = new CloudinaryService(mockConfigService);
  });

  it('configures cloudinary on initialization', () => {
    expect(configMock).toHaveBeenCalledWith({
      cloud_name: 'test-cloud',
      api_key: 'test-key',
      api_secret: 'test-secret',
      secure: true,
    });
  });

  it('rejects unsupported file extensions in validateFile', () => {
    const invalidFile = createSampleFile({ originalname: 'script.exe' });
    expect(() => service.validateFile(invalidFile, 'image')).toThrow(
      BadRequestException,
    );
  });

  it('streams buffer to Cloudinary and returns secure URL & publicId', async () => {
    uploadStreamMock.mockImplementation(
      (
        _options: unknown,
        cb: (err: unknown, result?: Record<string, unknown>) => void,
      ) => {
        const stream = new PassThrough();
        stream.on('finish', () => {
          cb(null, {
            secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/dream.png',
            public_id: 'goalshare/vision-boards/u1/dream',
            resource_type: 'image',
            bytes: 16,
            format: 'png',
          });
        });
        return stream;
      },
    );

    const result = await service.uploadFile(
      createSampleFile(),
      'image',
      'vision-boards/u1',
    );

    expect(result).toEqual({
      url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/dream.png',
      publicId: 'goalshare/vision-boards/u1/dream',
      resourceType: 'image',
      bytes: 16,
      format: 'png',
    });
  });

  it('throws InternalServerErrorException when Cloudinary credentials are missing', async () => {
    const emptyConfig = {
      get: vi.fn().mockReturnValue(undefined),
    } as unknown as ConfigService<never, true>;
    const unconfigured = new CloudinaryService(emptyConfig);

    await expect(
      unconfigured.uploadFile(createSampleFile(), 'image'),
    ).rejects.toThrow(InternalServerErrorException);
  });

  it('deletes Cloudinary asset by publicId', async () => {
    await service.deleteFile('goalshare/vision-boards/u1/dream', 'image');
    expect(destroyMock).toHaveBeenCalledWith(
      'goalshare/vision-boards/u1/dream',
      { resource_type: 'image' },
    );
  });
});
