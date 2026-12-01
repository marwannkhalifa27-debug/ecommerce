import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateProductDto {
  @ApiProperty({
    example: 'Wireless Mechanical Keyboard',
    minLength: 2,
    maxLength: 150,
  })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({
    example: 'wireless-mechanical-keyboard',
    description: 'Auto-generated from name if omitted',
  })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  slug?: string;

  @ApiProperty({
    example: 'Hot-swappable 75% mechanical keyboard with tactile switches.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  description: string;

  @ApiProperty({
    example: 12999,
    description: 'Price in integer cents (12999 = $129.99)',
    minimum: 0,
  })
  @IsInt()
  @Min(0)
  price: number;

  @ApiProperty({ example: 25, minimum: 0 })
  @IsInt()
  @Min(0)
  stock: number;

  @ApiProperty({ example: '65f0c0a2c5a1b2d3e4f5a6b7' })
  @IsMongoId()
  category: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['https://cdn.example.com/keyboard.jpg'],
  })
  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  images?: string[];

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
