import { S3Client } from '@aws-sdk/client-s3';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3_CLIENT, StorageService } from './storage.service.js';

@Module({
  providers: [
    {
      provide: S3_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): S3Client | null => {
        const region = config.get<string>('AWS_REGION');
        const bucket = config.get<string>('AWS_S3_BUCKET');
        const accessKeyId = config.get<string>('AWS_ACCESS_KEY_ID');
        const secretAccessKey = config.get<string>('AWS_SECRET_ACCESS_KEY');

        if (!region || !bucket || !accessKeyId || !secretAccessKey) {
          return null;
        }

        return new S3Client({
          region,
          credentials: { accessKeyId, secretAccessKey },
        });
      },
    },
    StorageService,
  ],
  exports: [StorageService],
})
export class StorageModule {}
