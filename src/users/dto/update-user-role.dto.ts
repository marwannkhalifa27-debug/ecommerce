import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { Role } from '../../common/enums/role.enum.js';

export class UpdateUserRoleDto {
  @ApiProperty({ enum: Role, example: Role.Admin })
  @IsEnum(Role)
  role: Role;
}
