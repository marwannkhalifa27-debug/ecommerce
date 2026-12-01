import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { isDuplicateKeyError } from '../common/filters/mongo-exception.filter.js';
import { Role } from '../common/enums/role.enum.js';
import { User, UserDocument } from '../users/schemas/user.schema.js';
import { CreateAuthDto, LoginDto } from './dto/create-auth.dto.js';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly jwtService: JwtService,
  ) {}

  async signup(createAuthDto: CreateAuthDto) {
    const email = createAuthDto.email.toLowerCase().trim();
    const exists = await this.userModel.exists({ email });
    if (exists) {
      throw new ConflictException('This email is already registered');
    }

    const hashedPassword = await bcrypt.hash(createAuthDto.password, 10);

    try {
      const user = await this.userModel.create({
        fullName: createAuthDto.fullName.trim(),
        email,
        password: hashedPassword,
        role: Role.Customer,
      });

      return {
        message: 'Registered successfully',
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        },
      };
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }
  }

  async login(dto: LoginDto) {
    const user = await this.userModel
      .findOne({ email: dto.email.toLowerCase().trim() })
      .select('+password');

    const hashed = user?.password ?? DUMMY_HASH;
    const isValid = await bcrypt.compare(dto.password, hashed);

    if (!user || !isValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const token = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return {
      message: 'Logged in successfully',
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
      },
    };
  }
}
