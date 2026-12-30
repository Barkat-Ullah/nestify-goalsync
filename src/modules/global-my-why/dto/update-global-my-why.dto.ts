import { PartialType } from '@nestjs/mapped-types';
import { CreateGlobalMyWhyDto } from './create-global-my-why.dto.js';

export class UpdateGlobalMyWhyDto extends PartialType(CreateGlobalMyWhyDto) {}
