import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PaginatedResult,
  PaginationQueryDto,
} from '../common/dto/pagination-query.dto.js';
import { UpdateUserRoleDto } from './dto/update-user-role.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { User, UserDocument } from './schemas/user.schema.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  async getProfile(userId: string) {
    const user = await this.userModel.findById(userId).lean();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async updateProfile(userId: string, dto: UpdateUserDto) {
    const update: Partial<User> = {};
    if (dto.fullName !== undefined) {
      update.fullName = dto.fullName.trim();
    }

    const user = await this.userModel
      .findByIdAndUpdate(userId, update, { returnDocument: 'after' })
      .lean();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async findAll(query: PaginationQueryDto): Promise<PaginatedResult<User>> {
    const { page, limit } = query;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.userModel
        .find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.userModel.countDocuments(),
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

  async findById(id: string) {
    const user = await this.userModel.findById(id).lean();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async updateRole(id: string, dto: UpdateUserRoleDto) {
    const user = await this.userModel
      .findByIdAndUpdate(
        id,
        { role: dto.role },
        { returnDocument: 'after' },
      )
      .lean();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }
}
