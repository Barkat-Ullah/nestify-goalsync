import { PartialType } from '@nestjs/mapped-types';
import { CreateGlobalAffirmationDto } from './create-global-affirmation.dto.js';

export class UpdateGlobalAffirmationDto extends PartialType(CreateGlobalAffirmationDto) {}
