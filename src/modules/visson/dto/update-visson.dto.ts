import { PartialType } from '@nestjs/mapped-types';
import { CreateVissonDto } from './create-visson.dto.js';

export class UpdateVissonDto extends PartialType(CreateVissonDto) {}
