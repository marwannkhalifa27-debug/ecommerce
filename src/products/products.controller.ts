import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe.js';
import type { UploadedImageFile } from '../storage/storage.service.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import {
  AdminProductQueryDto,
  ProductQueryDto,
} from './dto/product-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { ProductsService } from './products.service.js';

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'List active products with pagination, filtering, search, and sort (public)',
  })
  findAllPublic(@Query() query: ProductQueryDto) {
    return this.productsService.findAllPublic(query);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Get('admin')
  @ApiOperation({
    summary: 'List all products including inactive ones (admin only)',
  })
  findAllAdmin(@Query() query: AdminProductQueryDto) {
    return this.productsService.findAllAdmin(query);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Get('admin/:idOrSlug')
  @ApiOperation({
    summary: 'Get any product by ID or slug including inactive (admin only)',
  })
  findOneAdmin(@Param('idOrSlug') idOrSlug: string) {
    return this.productsService.findOneAdmin(idOrSlug);
  }

  @Public()
  @Get(':idOrSlug')
  @ApiOperation({ summary: 'Get active product by ID or slug (public)' })
  findOnePublic(@Param('idOrSlug') idOrSlug: string) {
    return this.productsService.findOnePublic(idOrSlug);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Post()
  @ApiOperation({ summary: 'Create a product (admin only)' })
  create(@Body() dto: CreateProductDto) {
    return this.productsService.create(dto);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Patch(':id')
  @ApiOperation({ summary: 'Update a product (admin only)' })
  update(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(id, dto);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Delete(':id')
  @ApiOperation({ summary: 'Soft-delete (deactivate) a product (admin only)' })
  remove(@Param('id', ParseObjectIdPipe) id: string) {
    return this.productsService.softDelete(id);
  }

  @ApiBearerAuth()
  @Roles(Role.Admin)
  @Post(':id/images')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
        },
      },
    },
  })
  @ApiOperation({ summary: 'Upload product images to S3 (admin only)' })
  @UseInterceptors(
    FilesInterceptor('files', 5, {
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
          cb(
            new BadRequestException(
              'Only JPEG, PNG, and WebP images are allowed',
            ),
            false,
          );
          return;
        }
        cb(null, true);
      },
    }),
  )
  uploadImages(
    @Param('id', ParseObjectIdPipe) id: string,
    @UploadedFiles() files: UploadedImageFile[],
  ) {
    return this.productsService.uploadImages(id, files);
  }
}
