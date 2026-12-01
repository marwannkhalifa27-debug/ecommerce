import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';

export const S3_CLIENT = Symbol('S3_CLIENT');

export interface UploadedImageFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

@Injectable()
export class StorageService {
  private readonly bucket: string | undefined;
  private readonly region: string | undefined;
  private readonly publicUrlBase: string | undefined;

  constructor(
    private readonly config: ConfigService,
    @Optional() @Inject(S3_CLIENT) private readonly s3Client: S3Client | null,
  ) {
    this.region = this.config.get<string>('AWS_REGION');
    this.bucket = this.config.get<string>('AWS_S3_BUCKET');
    this.publicUrlBase = this.config.get<string>('AWS_S3_PUBLIC_URL');
  }

  isConfigured(): boolean {
    return this.s3Client !== null && Boolean(this.bucket);
  }

  async uploadProductImage(
    productId: string,
    file: UploadedImageFile,
  ): Promise<string> {
    if (!this.s3Client || !this.bucket) {
      throw new ServiceUnavailableException(
        'S3 storage is not configured. Set AWS_REGION, AWS_S3_BUCKET, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY.',
      );
    }

    const ext = extname(file.originalname).toLowerCase() || '.jpg';
    const key = `products/${productId}/${randomUUID()}${ext}`;

    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      }),
    );

    if (this.publicUrlBase) {
      return `${this.publicUrlBase.replace(/\/+$/, '')}/${key}`;
    }

    return `https://${this.bucket}.s3.${this.region}.amazonaws.com/${key}`;
  }

  async deleteByUrl(url: string): Promise<void> {
    if (!this.s3Client || !this.bucket) {
      return;
    }

    const key = this.extractKeyFromUrl(url);
    if (!key) {
      return;
    }

    await this.s3Client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }

  private extractKeyFromUrl(url: string): string | null {
    try {
      const parsed = new URL(url);
      return parsed.pathname.replace(/^\/+/, '') || null;
    } catch {
      return null;
    }
  }
}
