import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';

export class CreatePaymentIntentDto {
  @ApiProperty({ example: '65f0c0a2c5a1b2d3e4f5a6b7' })
  @IsMongoId()
  orderId: string;
}
