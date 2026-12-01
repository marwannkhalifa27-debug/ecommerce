import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { Role } from '../../common/enums/role.enum.js';

@Schema({ timestamps: true, strictQuery: true })
export class User {
  @Prop({ required: true, unique: true, trim: true, lowercase: true })
  email: string;

  @Prop({
    required: true,
    select: false,
    trim: true,
    minlength: 8,
    maxlength: 100,
  })
  password: string;

  @Prop({ required: true, trim: true, minlength: 2, maxlength: 50 })
  fullName: string;

  @Prop({
    type: String,
    enum: Object.values(Role),
    default: Role.Customer,
  })
  role: Role;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);
