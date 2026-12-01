import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PaginatedResult,
  PaginationQueryDto,
} from '../common/dto/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { isDuplicateKeyError } from '../common/filters/mongo-exception.filter.js';
import { Product, ProductDocument } from '../products/schemas/product.schema.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { UpdateReviewDto } from './dto/update-review.dto.js';
import { Review, ReviewDocument } from './schemas/review.schema.js';

@Injectable()
export class ReviewsService {
  constructor(
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
  ) {}

  async create(userId: string, productId: string, dto: CreateReviewDto) {
    const product = await this.productModel.exists({
      _id: productId,
      isActive: true,
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    try {
      const review = await this.reviewModel.create({
        user: new Types.ObjectId(userId),
        product: new Types.ObjectId(productId),
        rating: dto.rating,
        comment: dto.comment?.trim(),
      });

      await this.recalculateProductRating(productId);
      return review;
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('You have already reviewed this product');
      }
      throw error;
    }
  }

  async findByProduct(
    productId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResult<Review>> {
    const { page, limit } = query;
    const skip = (page - 1) * limit;
    const filter = { product: new Types.ObjectId(productId) };

    const [data, total] = await Promise.all([
      this.reviewModel
        .find(filter)
        .populate('user', 'fullName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.reviewModel.countDocuments(filter),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async update(reviewId: string, userId: string, dto: UpdateReviewDto) {
    const review = await this.reviewModel.findById(reviewId);
    if (!review) {
      throw new NotFoundException('Review not found');
    }
    if (review.user.toString() !== userId) {
      throw new ForbiddenException('You can only edit your own reviews');
    }

    if (dto.rating !== undefined) review.rating = dto.rating;
    if (dto.comment !== undefined) review.comment = dto.comment.trim();
    await review.save();

    await this.recalculateProductRating(review.product.toString());
    return review;
  }

  async remove(reviewId: string, userId: string, role: Role) {
    const review = await this.reviewModel.findById(reviewId);
    if (!review) {
      throw new NotFoundException('Review not found');
    }
    if (role !== Role.Admin && review.user.toString() !== userId) {
      throw new ForbiddenException(
        'You do not have permission to delete this review',
      );
    }

    const productId = review.product.toString();
    await review.deleteOne();
    await this.recalculateProductRating(productId);

    return { message: 'Review deleted successfully' };
  }

  private async recalculateProductRating(productId: string): Promise<void> {
    const stats = await this.reviewModel.aggregate<{
      _id: Types.ObjectId;
      avgRating: number;
      count: number;
    }>([
      { $match: { product: new Types.ObjectId(productId) } },
      {
        $group: {
          _id: '$product',
          avgRating: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]);

    const averageRating = stats[0]
      ? Math.round(stats[0].avgRating * 100) / 100
      : 0;
    const reviewCount = stats[0]?.count ?? 0;

    await this.productModel.updateOne(
      { _id: productId },
      { $set: { averageRating, reviewCount } },
    );
  }
}
